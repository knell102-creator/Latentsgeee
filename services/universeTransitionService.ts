import { KnowledgeBase, PendingRealmMigration, PendingUniverseTransition, TimelineEvent } from '../types';
import { generateTimelineEventsService } from './geminiService';
import { sanitizeTimelineEvents } from '../utils/sanitizeUtils';

export interface OriginalWorkTimelineCallbacks {
    onPromptLog?: (prompt: string) => void;
    onChunk?: (chunk: string) => void;
    onProgress?: (msg: string) => void;
}

export const UNIVERSE_TRANSITION_PREFILL_TEXT =
    "</tuong_than>\n<thinking>\n[[SYSTEM: UNIVERSE_TRANSITION_PROTOCOL | INSPECTORS: ODIN & RASTAROCK | PRIORITY: ABSOLUTE]]\n";

/**
 * Tạo 10 sự kiện đầu tiên cho nguyên tác mới theo đúng cơ chế của Cuộc Phiêu Lưu Mới
 * (sử dụng generateTimelineEventsService + TimelineAccuracyService + sanitizeTimelineEvents).
 */
export const generateNewAdventureTimelineForWork = async (
    originalWorkName: string,
    callbacks?: OriginalWorkTimelineCallbacks
): Promise<{ events: TimelineEvent[]; rawText: string }> => {
    const trimmedWork = originalWorkName.trim();
    const storySummaryForSetup = [
        `Nguyên tác: ${trimmedWork}.`,
        `Hãy lập kịch bản 10 sự kiện mở đầu theo đúng trình tự thời gian nguyên bản của tác phẩm "${trimmedWork}" như cơ chế khởi tạo ở Cuộc Phiêu Lưu Mới.`
    ].join('\n');

    const result = await generateTimelineEventsService(
        storySummaryForSetup,
        trimmedWork,
        undefined,
        callbacks?.onPromptLog,
        callbacks?.onChunk,
        callbacks?.onProgress
    );

    return {
        events: sanitizeTimelineEvents(result.events || []),
        rawText: result.rawText || ''
    };
};

/**
 * Cập nhật KnowledgeBase khi người chơi chấp nhận chuyển sang nguyên tác mới:
 * - Thay thế hoàn toàn dòng thời gian bằng 10 sự kiện đầu của nguyên tác mới.
 * - Đồng bộ originalWork & originalStorySummary để các lượt sau không bị kéo về thế giới cũ.
 * - Đặt lại arcState về mốc sự kiện #1 (index 0).
 * - Kích hoạt cờ cơ học pendingUniverseTransition (chỉ kích hoạt 1 lần ở lượt gửi tiếp theo).
 */
export const applyOriginalWorkSwitchToKb = (
    prevKb: KnowledgeBase,
    newOriginalWork: string,
    newTimelineEvents: TimelineEvent[]
): KnowledgeBase => {
    if (!prevKb.worldConfig) return prevKb;

    const trimmedNewWork = newOriginalWork.trim();
    const previousWork =
        prevKb.worldConfig.originalWork?.trim() ||
        prevKb.worldConfig.theme?.trim() ||
        'Thế giới hiện tại';

    const shouldTriggerUniverseShift =
        trimmedNewWork.length > 0 &&
        trimmedNewWork.toLowerCase() !== previousWork.toLowerCase();

    const currentTurn = prevKb.playerStats?.turn ?? 1;
    const preLocId = prevKb.currentLocationId;

    const allExistingNpcs = [
        ...(prevKb.discoveredNPCs || []),
        ...(prevKb.wives || []),
        ...(prevKb.slaves || []),
        ...(prevKb.prisoners || []),
        ...(prevKb.companions || [])
    ];
    const preTransitionNpcIds = Array.from(
        new Set(allExistingNpcs.map((n: any) => n?.id).filter((id): id is string => typeof id === 'string' && id.length > 0))
    );

    const displacedSet = new Set<string>();
    (prevKb.companions || []).forEach((c: any) => {
        if (c?.id) displacedSet.add(c.id);
    });
    const addIfDisplacedWithMc = (list: any[] | undefined, treatUnsetLocAsWithMc: boolean) => {
        (list || []).forEach((npc: any) => {
            if (!npc?.id) return;
            if (preLocId && npc.locationId === preLocId) {
                displacedSet.add(npc.id);
            } else if (treatUnsetLocAsWithMc && !npc.locationId) {
                displacedSet.add(npc.id);
            }
        });
    };
    addIfDisplacedWithMc(prevKb.discoveredNPCs, false);
    addIfDisplacedWithMc(prevKb.wives, true);
    addIfDisplacedWithMc(prevKb.slaves, true);
    addIfDisplacedWithMc(prevKb.prisoners, true);

    const realmMigrationPayload: PendingRealmMigration | undefined = shouldTriggerUniverseShift
        ? {
              fromOriginalWork: previousWork,
              toOriginalWork: trimmedNewWork,
              triggeredAtTurn: prevKb.playerStats?.turn ?? 0,
              preTransitionLocationId: preLocId,
              preTransitionNpcIds,
              displacedNpcIds: Array.from(displacedSet)
          }
        : prevKb.pendingRealmMigration;

    return {
        ...prevKb,
        worldConfig: {
            ...prevKb.worldConfig,
            originalWork: trimmedNewWork,
            originalStorySummary: `Thế giới hiện hành theo nguyên tác: ${trimmedNewWork}`,
            timelineEvents: newTimelineEvents
        },
        arcState: {
            phase: prevKb.arcState?.phase ?? 'cooldown',
            turnCount: 0,
            questIssued: false,
            originalTimelineIndex: 0,
            targetEvent: newTimelineEvents[0]?.eventName || null,
            originalEventResolved: false,
            timelineEventStartTurn: currentTurn,
            lastCanonNews: prevKb.arcState?.lastCanonNews
        },
        pendingUniverseTransition: shouldTriggerUniverseShift
            ? {
                  fromOriginalWork: previousWork,
                  toOriginalWork: trimmedNewWork,
                  triggeredAtTurn: prevKb.playerStats?.turn ?? 0
              }
            : prevKb.pendingUniverseTransition,
        pendingRealmMigration: realmMigrationPayload
    };
};

/**
 * Đồng bộ thêm các NPC cũ vừa bị dịch chuyển sang địa điểm mới cùng MC sau khi lượt chuyển vũ trụ kết thúc.
 */
export const syncDisplacedNpcsAfterTransitionTurn = (kb: KnowledgeBase): PendingRealmMigration | undefined => {
    if (!kb.pendingRealmMigration) return undefined;
    const preSet = new Set(kb.pendingRealmMigration.preTransitionNpcIds || []);
    const displacedSet = new Set(kb.pendingRealmMigration.displacedNpcIds || []);
    const newLocId = kb.currentLocationId;

    if (newLocId) {
        const allNpcsAfter = [
            ...(kb.discoveredNPCs || []),
            ...(kb.wives || []),
            ...(kb.slaves || []),
            ...(kb.prisoners || []),
            ...(kb.companions || [])
        ];
        allNpcsAfter.forEach((npc: any) => {
            if (npc?.id && preSet.has(npc.id) && npc.locationId === newLocId) {
                displacedSet.add(npc.id);
            }
        });
    }

    return {
        ...kb.pendingRealmMigration,
        displacedNpcIds: Array.from(displacedSet)
    };
};

/**
 * Tạo chuỗi User Input ghi đè hoàn toàn hành động người chơi nhập ở lượt chuyển vũ trụ.
 */
export const buildOverriddenTransitionAction = (
    transition: PendingUniverseTransition,
    rawPlayerAction: string
): string => {
    const trimmedInput = rawPlayerAction.trim();
    return `[LỆNH CƠ HỌC CHUYỂN VŨ TRỤ 1 LẦN - ĐÈ LÊN MỌI HÀNH ĐỘNG NGƯỜI CHƠI]: Bỏ qua hoàn toàn hành động người chơi vừa nhập${trimmedInput ? ` ("${trimmedInput}")` : ''}. Lượt này CHỈ tập trung mô tả phân cảnh chuyển đổi thế giới từ "${transition.fromOriginalWork}" sang nguyên tác mới "${transition.toOriginalWork}", xuất phát đúng từ hiện trạng vật lý và địa điểm ngay trước đó của nhân vật chính.`;
};

/**
 * Chỉ thị chuyển vũ trụ đặt trong dynamic_memory_layers_7.
 */
export const buildUniverseTransitionPrompt = (
    transition: PendingUniverseTransition,
    playerName: string
): string => `
<chuyen_vu_tru_nguyen_tac_+he_thong_1>
================
[CHỈ THỊ CƠ HỌC CHUYỂN ĐỔI VŨ TRỤ - GHI ĐÈ HÀNH ĐỘNG & CHỈ CHẠY 1 LẦN]:
- Vũ trụ / Nguyên tác trước đó: "${transition.fromOriginalWork}"
- Nguyên tác mới cần chuyển sang: "${transition.toOriginalWork}"
- Nhân vật chính (MC): "${playerName || 'Nhân vật chính'}"

NGUYÊN TẮC BẮT BUỘC TUYỆT ĐỐI CHO LƯỢT NÀY:
1. ĐÈ LÊN MỌI HÀNH ĐỘNG NGƯỜI NHẬP: Không kể tiếp hành động chiến đấu, ẩn nấp hay sinh hoạt thông thường của thế giới cũ. Toàn bộ lượt này CHỈ tập trung mô tả cảnh chuyển dịch sang thế giới mới "${transition.toOriginalWork}".
2. TÔN TRỌNG HIỆN TRẠNG KHỞI ĐIỂM (CẤM RETCON / CẤM BỊA QUÁ KHỨ):
   - Phải bắt đầu đúng từ vị trí không gian và cơ thể hiện có của MC ngay cuối lượt trước (ví dụ: nếu MC đang ở trong hang động, mật thất, rừng sâu hay bên cạnh NPC nào đó thì biến cố chuyển giới phải nổ ra ngay tại đúng nơi đó).
   - TUYỆT ĐỐI CẤM tự ý sửa đổi quá khứ, thân phận hay vị trí trước khi chuyển giới (CẤM các kiểu phi lý như đang ở hang động bỗng viết "vị trí đổi sang Vũ Vương Phủ" hay "MC đột nhiên nhận ra mình có/bị tước Chí Tôn Cốt"!). MC mang chính thân xác, ký ức, tu vi và hành trang hiện tại đi xuyên qua thế giới mới.
3. DIỄN TẢ TRỌN VẸN QUÁ TRÌNH CHUYỂN THẾ GIỚI:
   - Tùy đặc thù từ "${transition.fromOriginalWork}" sang "${transition.toOriginalWork}" mà kích hoạt biến cố chuyển giới phù hợp ngay tại hiện trường (truyền tống trận phi thăng lóe sáng, vết nứt tinh vực/không gian xé toạc hang động, cổng dị giới nuốt chửng, hoặc Truck-kun / không gian chuyển sinh nếu khác hẳn thể loại).
   - Kết thúc cảnh bằng khoảnh khắc MC (và các NPC đồng hành bị cuốn theo nếu hợp lý) thực sự đặt chân/tỉnh dậy tại điểm hạ cánh mở màn bên trong thiên địa của "${transition.toOriginalWork}".
4. CẬP NHẬT DỮ LIỆU: Trong <update_data>, đề xuất cập nhật vị trí mới của MC đến điểm hạ cánh tương ứng ở thế giới "${transition.toOriginalWork}" và cập nhật trạng thái an toàn bối cảnh phù hợp. Không kích hoạt chiến đấu ([BEGIN_COMBAT]) trong lượt chuyển giới này.
================
</chuyen_vu_tru_nguyen_tac_+he_thong_1>
`;

/**
 * Quy trình suy nghĩ chuyên biệt thay thế hoàn toàn quy trình thẩm định cũ trong lượt chuyển vũ trụ,
 * chỉ do hai thanh tra Odin và Rastarock phụ trách.
 */
export const buildOdinRastarockTransitionThinkingPrompt = (
    knowledgeBase: KnowledgeBase,
    transition: PendingUniverseTransition,
    narrationMin: number,
    narrationMax: number,
    currMcName: string,
    rawPlayerAction: string
): string => {
    const currentLoc = (knowledgeBase.discoveredLocations || []).find(
        (loc) => loc.id === knowledgeBase.currentLocationId
    );
    const currentLocDesc = currentLoc
        ? `${currentLoc.name}${currentLoc.description ? ` (${currentLoc.description})` : ''}`
        : 'Vị trí ngay cuối lượt trước';

    const nearbyNpcs = [
        ...(knowledgeBase.discoveredNPCs || []),
        ...(knowledgeBase.wives || []),
        ...(knowledgeBase.slaves || []),
        ...(knowledgeBase.prisoners || []),
    ]
        .filter((n) => !knowledgeBase.currentLocationId || n.locationId === knowledgeBase.currentLocationId)
        .slice(0, 8)
        .map((n) => n.name)
        .filter(Boolean);

    const npcSummary = nearbyNpcs.length > 0 ? nearbyNpcs.join(', ') : 'Không có NPC cố định đi kèm';

    return `
<qui_trinh_chuyen_the_gioi_+odin_rastarock>
================
⚠️ CHẾ ĐỘ ĐẶC BIỆT (CHỈ ÁP DỤNG 1 LẦN DUY NHẤT): THAY THẾ TOÀN BỘ QUY TRÌNH THẨM ĐỊNH CŨ!
Trong lượt này, BÃI BỎ hoàn toàn 7-8 bước thẩm định cũ (không dùng Loki, Heimdall, Nidhogg, Athena, Hermes, Urd, Nemesis, Ymir, Hades, Apollo, Game Theory hay Canon Convergence).
CHỈ DUY NHẤT HAI THANH TRA **Odin** VÀ **Rastarock** TRỰC TIẾP SUY NGHĨ VÀ DÀN DỰNG CẢNH CHUYỂN THẾ GIỚI BÊN TRONG <thinking>:

<thinking>
[[SYSTEM: UNIVERSE_TRANSITION_PROTOCOL | INSPECTORS: ODIN & RASTAROCK | PRIORITY: ABSOLUTE]]

[1] ODIN — CHỐT HIỆN TRẠNG GỐC & KHÓA CẤM RETCON:
- Xác nhận lệnh cơ học đã ĐÈ LÊN input người chơi ("${rawPlayerAction.trim() || 'Không có'}"). Lượt này KHÔNG xử lý hành động cũ mà chỉ tập trung 100% mô tả cảnh chuyển qua thế giới mới "${transition.toOriginalWork}".
- Khóa cứng điểm xuất phát hiện tại từ cuối lượt trước:
  + Nhân vật chính: ${currMcName} (Cảnh giới hiện tại: ${knowledgeBase.playerStats?.realm || 'Chưa rõ'}, giữ nguyên thể chất/ký ức/vật phẩm hiện có).
  + Địa điểm ngay trước khi chuyển giới: ${currentLocDesc}.
  + NPC đang ở cùng cảnh (nếu có): ${npcSummary}.
- Lệnh cấm của Odin: Cấm biến đổi hiện trường gốc trước khi chuyển giới (đang ở hang động thì bắt đầu từ hang động, CẤM tự đổi sang Vũ Vương Phủ hay bất kỳ nơi nào khác). Cấm tự gán thân phận, huyết mạch hay bi kịch nguyên tác mới vào quá khứ của MC (CẤM tự bịa kiểu "MC nhận ra mình có/bị tước Chí Tôn Cốt").

[2] RASTAROCK — KIẾN TẠO BIẾN CỐ CHUYỂN VŨ TRỤ (${transition.fromOriginalWork} -> ${transition.toOriginalWork}):
- Chọn phương thức chuyển giới tự nhiên, kịch tính và tương thích với cặp thế giới "${transition.fromOriginalWork}" -> "${transition.toOriginalWork}":
  + Xuất phát ngay tại "${currentLocDesc}": tạo hiện tượng dị biến không gian (vết nứt hư không, truyền tống trận cổ bùng nổ, cơn lốc tinh vực, cổng dịch chuyển hoặc chuyển sinh dị giới tùy sắc thái 2 bộ truyện).
  + Miêu tả trực quan cảm giác đứt gãy pháp tắc cũ, xuyên qua khoảng không đa vũ trụ và hạ cánh xuống một điểm mở màn hợp lý trong thiên địa "${transition.toOriginalWork}" (như sơn cốc hoang vu, bìa rừng, trấn nhỏ hoặc không gian chuyển sinh khởi đầu) với chính thân phận thực tế của ${currMcName}.
  + Kiểm tra độ dài mục tiêu: khoảng ${narrationMin}-${narrationMax} chữ bên trong <content>, nhịp văn dồn dập, giàu cảm quan không-thời gian, KHÔNG kích hoạt combat ở lượt này.
  + Chốt yêu cầu cho <update_data>: cập nhật vị trí mới của MC sang điểm hạ cánh tại thế giới "${transition.toOriginalWork}" bằng ngôn ngữ tự nhiên (nếu đổi nơi ở), và tạo 3-4 lựa chọn <choice> thích hợp cho bước chân đầu tiên tại thế giới mới.
</thinking>
================
</qui_trinh_chuyen_the_gioi_+odin_rastarock>
`;
};

/**
 * System Instruction chuyên biệt cho 1 lượt chuyển vũ trụ (thay thế TRIBUNAL AUDIT 8 bước và canon_convergence_template cũ).
 */
export const buildUniverseTransitionSystemInstruction = (
    transition: PendingUniverseTransition,
    narrationMin: number,
    narrationMax: number,
    currMcName: string
): string => `
<universe_transition_system_instruction>
Bạn là hệ thống dẫn chuyện đa vũ trụ đang thực thi lệnh chuyển đổi thế giới cơ học 1 lần duy nhất từ "${transition.fromOriginalWork}" sang "${transition.toOriginalWork}".

[QUY TẮC BẮT BUỘC TRONG LƯỢT NÀY]:
1. BẮT ĐẦU PHẢN HỒI NGAY BẰNG </tuong_than> RỒI ĐẾN <thinking> (nếu xuất XML), bên trong <thinking> CHỈ có hai thanh tra **Odin** và **Rastarock** thảo luận chuyển thế giới theo đúng khung <qui_trinh_chuyen_the_gioi_+odin_rastarock>. Tuyệt đối không dùng hội đồng 7-8 thanh tra cũ.
2. ĐÈ LÊN MỌI HÀNH ĐỘNG NGƯỜI NHẬP: Bỏ qua hành động thường nhật mà người chơi vừa gõ; lượt này CHỈ tập trung miêu tả cảnh chuyển từ vũ trụ cũ sang vũ trụ mới "${transition.toOriginalWork}".
3. KHÔNG RETCON QUÁ KHỨ HAY ĐỊA ĐIỂM GỐC: Xuất phát đúng tại hiện trường cuối lượt trước của ${currMcName}. Không tự ý biến hang động/nơi ở hiện tại thành địa danh của nguyên tác mới trước khi chuyển giới, và không tự ý nhồi ghép thân phận nguyên tác (như "MC nhận ra mình có Chí Tôn Cốt" hay "đang ở Vũ Vương Phủ") vào người MC.
4. CẤU TRÚC ĐẦU RA CHUẨN:
   - <content>...</content>: Dài khoảng ${narrationMin}-${narrationMax} chữ tiếng Việt, ngôi thứ ba, miêu tả chi tiết biến cố xé rách không gian / truyền tống / xuyên giới và khoảnh khắc MC đặt chân đến thiên địa mới "${transition.toOriginalWork}". Không kích hoạt [BEGIN_COMBAT] trong lượt này.
   - <entity_tracking>...</entity_tracking> (nếu cần ghi nhận vị trí MC/NPC sau khi hạ cánh).
   - <update_data>...</update_data>: Viết bằng ngôn ngữ tự nhiên yêu cầu cập nhật địa điểm hạ cánh mới trong thế giới "${transition.toOriginalWork}" (và trạng thái an toàn địa điểm nếu phù hợp). Không dùng tag ngoặc vuông tự chế bên trong thinking.
   - <choice>...</choice>: 3-4 lựa chọn tiếp theo theo mẫu [CHOICE: "Hành động" - "Suy nghĩ chủ quan"] phù hợp với hoàn cảnh vừa đặt chân tới "${transition.toOriginalWork}".
</universe_transition_system_instruction>
`;
