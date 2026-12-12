import { normalizeTargetModelId } from "../../utils/modelConfigSanitizer";

/**
 * Danh sách chính xác các model áp dụng cơ chế Neo mẫu đa lượt (Multi-Turn Anchor)
 * kết hợp Khung điền khuyết (Recency Lock) ở cuối lượt user:
 * - gemini-4-hydrogen
 * - gemini-3.8-flash, gemini-3.7-flash, gemini-3.6-flash, gemini-3.5-flash
 * Toàn bộ các model khác ngoài danh sách này giữ nguyên 100% cơ chế cũ.
 */
export const MULTI_TURN_ANCHOR_TARGET_MODELS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
] as const;

const ANCHOR_TARGET_MODEL_SET = new Set<string>(MULTI_TURN_ANCHOR_TARGET_MODELS);

export function isMultiTurnAnchorTargetModel(modelId?: string): boolean {
  return ANCHOR_TARGET_MODEL_SET.has(normalizeTargetModelId(modelId));
}

export const ANCHOR_SAMPLE_USER_TURN = `[MẪU THAM CHIẾU ĐỊNH DẠNG ĐẦU RA CHUẨN]
<world_state_sample>
  MC: Lâm Phong | Cảnh giới: Luyện Khí Tầng 3 | HP: 120/120 | MP: 80/80 | Vị trí: Thanh Dương Trấn - Trà Lâu
  NPC tại chỗ: Lý Thanh (Luyện Khí Tầng 2, mặc thanh sam gọn gàng)
</world_state_sample>
<instruction_sample>
  Hành động mẫu: Lâm Phong nhấp chén trà, quan sát Lý Thanh đang thì thầm với chưởng quỹ rồi bước lại bắt chuyện.
  Yêu cầu: Tuân thủ tuyệt đối strict_workflow_rules: bắt đầu ngay bằng <thinking>, điền đủ các bước tư duy chuẩn, chốt "Bắt đầu viết" trước </thinking>, rồi mới đến <content>, <bối cảnh>, <update_data>, <choice>.
</instruction_sample>`;

export const ANCHOR_SAMPLE_MODEL_TURN = `<thinking>
- **World Context:** Bối cảnh: Thế giới tu tiên tự do (Thanh Dương Trấn). Logic nguyên tác/bối cảnh: Trấn nhỏ yên bình bề ngoài nhưng có ám lưu giao dịch tin tức ở trà lâu.
- **Tu DuyThinking_#2:**
  1. Hành động tiếp cận hỏi thăm tự nhiên ở trà lâu là hợp lý với bối cảnh, không cần gieo xác suất phi lý.
  2. Tác động thế giới: Khơi mở manh mối tin đồn mới tại trấn và tăng tương tác với Lý Thanh.
  3. Method Acting NPC (Lý Thanh): Mình là tán tu Luyện Khí Tầng 2 kiếm sống bằng tin tức; trước đây vừa trao đổi mật tin với chưởng quỹ; sau này sẽ giữ thái độ cảnh giác nhưng sẵn sàng bán tin nếu thấy có lợi.
  4. MC hiện tại: Lâm Phong (MC người chơi, không có thiết lập xuyên không hiện đại -> tuyệt đối không biết cốt truyện nguyên tác, coi Lý Thanh như người xa lạ mới gặp và chỉ đánh giá qua biểu hiện trước mắt).
  5. Địa điểm hiện tại: Trà Lâu thuộc Thanh Dương Trấn đã an toàn (isSafeZone = true).
  6. Địa điểm mới: Không tạo địa điểm chính mới, tiếp tục diễn biến tại địa điểm phụ hiện có.
  7. Realm Update Validation: Không hạ cấp cảnh giới của MC hay NPC.
- **Combat Check:** KHÔNG (chỉ là giao tiếp thăm dò, không phát sinh giao tranh trực diện nên không xuất [BEGIN_COMBAT]).
- **Chan Chinh Be Ngoai:** Lý Thanh mặc thanh sam gọn gàng, khớp đúng mô tả <bề_ngoài>, không cần chỉnh trang thêm.
- **Data Audit:** HP MC 120/120, MP 80/80, Lý Thanh affinity trung lập, vị trí Thanh Dương Trấn - Trà Lâu.
- **Syntax Audit:** Luyện Khí + Tầng 3 -> Luyện Khí Tầng 3.
- **Narrative Blueprint:** Mở cảnh không khí trà lâu ồn ã nhẹ -> Lâm Phong tiến lại bàn Lý Thanh dò hỏi -> phản ứng dè chừng của Lý Thanh. Rải đủ audit_log theo mốc từ.
Bắt đầu viết
</thinking>
<content>
Hơi trà nóng bốc lên nghi ngút giữa gian trà lâu ồn ã tiếng bước chân khách bộ hành. Lâm Phong đặt nhẹ chén sứ xuống mặt bàn gỗ, ánh mắt lướt qua tấm thanh sam phẳng phiu của Lý Thanh trước khi sải bước tiến lại gần...
</content>
<bối cảnh>Tiên hiệp / Tu tiên thời Đường Trung Quốc, gian trà lâu bằng gỗ kiến trúc thời Đường trong trấn nhỏ cổ phong, phong cách trang phục Hán phục thời Đường / thanh sam, giao lĩnh đại tụ sam gọn gàng</bối cảnh>
<update_data>
<relationship_update target="npc-ly-thanh@@Lý Thanh" affinity="+=2" status="Quen biết sơ" />
</update_data>
<choice>
[CHOICE: "Lên tiếng chào hỏi và mời Lý Thanh một chén trà" - "Muốn dò xét thái độ của y trước khi hỏi chuyện."]
</choice>`;

export interface MultiTurnAnchorOptions {
  effectivePrompt: string;
  inlineParts?: { mimeType: string; data: string }[];
  modelName?: string;
  category?: string;
  enableAnchor?: boolean;
  prefillModelText?: string;
}

export class MultiTurnThinkingAnchorBuilder {
  /**
   * Khung điền khuyết (Recency Lock) đặt ở cuối lượt user cuối cùng.
   */
  public static buildRecencyFillInBlankTemplate(isMainNarrative: boolean): string {
    if (!isMainNarrative) {
      return `[CHỈ DẪN ĐỊNH DẠNG BẮT ĐẦU PHẢN HỒI]:
- Ký tự đầu tiên xuất ra PHẢI tuân thủ đúng cấu trúc thẻ mà yêu cầu hệ thống chỉ định (không thêm lời chào hay giải thích thừa ngoài khung).`;
    }

    return `[KHUNG ĐIỀN KHUYẾT TƯ DUY BẮT BUỘC - RECENCY LOCK]:
TUYỆT ĐỐI KHÔNG viết lời chào hay vào thẳng lời kể trước thẻ tư duy. Ký tự đầu tiên bạn xuất ra BẮT BUỘC phải là "<thinking>" và điền đầy đủ theo đúng khung sườn sau (giống mẫu lượt phản hồi chuẩn ngay phía trên):

<thinking>
- **World Context:** [Điền bối cảnh hiện tại / Đồng nhân và logic áp dụng]
- **Tu DuyThinking_#2:**
  1. [Tính hợp lý với bối cảnh thế giới]
  2. [Tác động đến thế giới]
  3. [Method Acting NPC: Mình là ai? Trước đây làm gì? Sau này làm gì?]
  4. [Phân biệt MC với nhân vật nguyên tác & Kiểm tra xuyên không: Nếu MC không phải người xuyên không hiện đại, cấm để MC biết cốt truyện hay thân phận nguyên tác của NPC khi mới gặp lần đầu]
  5. [Kiểm tra an toàn địa điểm]
  6. [Ưu tiên địa điểm phụ nếu tạo địa điểm]
  7. [Realm Update Validation: không hạ cấp cảnh giới]
- **Combat Check:** [CÓ hoặc KHÔNG kèm kiểm tra MC tham chiến]
- **Chan Chinh Be Ngoai:** [Đối chiếu diện mạo/trang phục NPC với <bề_ngoài>]
- **Data Audit:** [HP, MP, Affinity, Vị trí]
- **Syntax Audit:** [Major Realm + Minor Realm -> Kết quả ghép lại, KHÔNG dùng dấu ngoặc ()]
- **Narrative Blueprint:** [Tổng số từ mục tiêu & kế hoạch rải mốc <audit_log>]
Bắt đầu viết
</thinking>
<content>
[Viết lời kể truyện ngay sau khi đóng </thinking>]
</content>
<bối cảnh>
[Ghi 1-2 câu ngắn gọn về thể loại/thời đại, không gian kiến trúc hiện tại và phong cách trang phục chung]
</bối cảnh>
<update_data>
[Xuất các cập nhật dữ liệu chuẩn xác]
</update_data>
<choice>
[Xuất 06-08 lựa chọn chuẩn xác]
</choice>`;
  }

  /**
   * Dựng mảng contents đa lượt [user mẫu -> model mẫu -> user thật + Recency Lock]
   * riêng cho nhóm 5 model mục tiêu (gemini-4-hydrogen, gemini-3.5/3.6/3.7/3.8-flash).
   * Mảng luôn kết thúc bằng role: "user".
   */
  public static buildAnchoredContents(options: MultiTurnAnchorOptions): any[] | null {
    const {
      effectivePrompt,
      inlineParts,
      modelName,
      category,
      enableAnchor = true,
    } = options;

    if (!enableAnchor || !isMultiTurnAnchorTargetModel(modelName)) {
      return null;
    }

    const isMainNarrative = !category || category === "main";
    const recencyTemplate = MultiTurnThinkingAnchorBuilder.buildRecencyFillInBlankTemplate(isMainNarrative);
    const finalUserText = `${effectivePrompt}\n\n${recencyTemplate}`;

    const finalUserParts: any[] = [];
    if (inlineParts && inlineParts.length > 0) {
      inlineParts.forEach((part) => {
        finalUserParts.push({
          inlineData: {
            mimeType: part.mimeType,
            data: part.data,
          },
        });
      });
    }
    finalUserParts.push({ text: finalUserText });

    // Chỉ chèn cặp Neo mẫu 2 lượt [user mẫu -> model mẫu] ở luồng kể chuyện chính (main)
    // để vừa ép khuôn <thinking> chuẩn xác, vừa không tốn token thừa ở tác vụ phụ.
    if (isMainNarrative) {
      return [
        {
          role: "user",
          parts: [{ text: ANCHOR_SAMPLE_USER_TURN }],
        },
        {
          role: "model",
          parts: [{ text: ANCHOR_SAMPLE_MODEL_TURN }],
        },
        {
          role: "user",
          parts: finalUserParts,
        },
      ];
    }

    return [
      {
        role: "user",
        parts: finalUserParts,
      },
    ];
  }
}
