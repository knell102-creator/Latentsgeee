import { WorldSettings } from '../types';
import { buildMcCanonKnowledgeIsolationRule } from './mcKnowledgeIsolationRules';

export function resolveHardMcPersonality(worldConfig?: WorldSettings | null): {
    personality: string;
    core: string;
    combined: string;
} {
    const personality = (worldConfig?.playerPersonality || "").trim();
    const core = (worldConfig?.playerPersonalityCore || "").trim();

    if (personality && core && personality.toLowerCase() !== core.toLowerCase()) {
        return {
            personality,
            core,
            combined: `${personality} (Cốt lõi: ${core})`,
        };
    }

    const single = personality || core;
    return {
        personality: single,
        core: core || personality,
        combined: single,
    };
}

export function getMCPersonalityDirectives(
    personalityDescription?: string,
    worldConfig?: WorldSettings | null
): string {
    const resolved = resolveHardMcPersonality(worldConfig);
    const desc = (personalityDescription ? personalityDescription.trim() : "") || resolved.combined;
    const mcName = worldConfig?.playerName?.trim() || "MC";

    return `
<qui_tac_tinh_cach_mc>
   <luat_khoa_cung_tinh_cach_mc_+qui_tac_tinh_cach_mc>================
1. BẢN NGUYÊN TÍNH CÁCH THẬT (HARD DATA LOCK - KHÔNG PHẢI DIỄN):
   - Tính cách cứng hiện tại của ${mcName} trong dữ liệu là: "${desc || "Kiên định, lý trí và có nguyên tắc ứng xử rõ ràng"}".
   - Đây là BẢN NGUYÊN THẬT (bản chất cốt lõi tự nhiên) của ${mcName}, xuất phát từ chính suy nghĩ, cảm xúc và động cơ bên trong, giúp ${mcName} tư duy và hành xử như một con người thật sự mang tính cách đó.
   - Kể chuyện, độc thoại nội tâm, giọng điệu và hành xử của ${mcName} BẮT BUỘC bám sát 100% bản nguyên này ngay từ lượt hiện tại.
2. CẤM BIẾN TÍNH CÁCH MỚI THÀNH "DIỄN XUẤT / VỎ BỌC" ĐỂ BẺ VỀ TÍNH CÁCH CŨ:
   - TUYỆT ĐỐI CẤM mô tả, ngầm hiểu hoặc hợp lý hóa rằng ${mcName} đang "diễn", "giả vờ", "đóng kịch", "làm bộ" hay dùng tính cách mới làm "vỏ bọc/bình phong" để che giấu bản chất cũ hay để lừa dối/thao túng người khác.
   - TUYỆT ĐỐI KHÔNG tra cứu lại lịch sử các lượt trước, tóm tắt cũ hay ký ức cũ để níu kéo tính cách cũ của ${mcName}. Nếu dữ liệu cứng hiện tại khác với lượt trước, mọi nét tính cách cũ ở lượt trước lập tức mất hiệu lực hoàn toàn.
3. CẤM TỰ THÊM TÍNH CÁCH MỚI & CẤM VẶN VẸO NỘI TÂM:
   - TUYỆT ĐỐI CẤM tự ý suy diễn, gán ghép thêm bất kỳ nét tính cách mới nào ngoài dữ liệu cứng ở trên.
   - CẤM vặn vẹo suy nghĩ bên trong và hành động bên ngoài theo kiểu "ngoài mặt đúng đắn nhưng bên trong khinh bỉ/toan tính hắc ám".
================</luat_khoa_cung_tinh_cach_mc_+qui_tac_tinh_cach_mc>
   <luat_cam_hac_hoa_+qui_tac_tinh_cach_mc>================
1. ĐỊNH HÌNH TÍNH CÁCH MC: ${desc ? `Nhân vật chính (${mcName}) mang bản nguyên tính cách cứng: "${desc}".` : `Nhân vật chính (${mcName}) giữ vững bản nguyên kiên định, lý trí và có nguyên tắc ứng xử rõ ràng.`}
2. LỆNH CẤM HẮC HOÁ & CHỐNG ĐỐI XÃ HỘI (ANTI-EDGE):
   - Trong toàn bộ quá trình suy nghĩ nội tâm lẫn lời kể, AI TUYỆT ĐỐI KHÔNG ĐƯỢC tự ý mô tả, vặn vẹo hay bẻ lái tâm lý, tính cách của MC sang hướng hắc ám, hắc hoá, tàn nhẫn vô cớ, khát máu, tha hoá nhân cách, tà đạo hoặc chống đối xã hội.
   - Không sử dụng các từ ngữ mô tả ánh mắt tàn độc, nụ cười thị huyết, toan tính lừa lọc hèn hạ, hay suy nghĩ tàn nhẫn vô cớ cho MC trừ khi người chơi chủ động ra lệnh rõ ràng trong lượt chơi.
   - BẤT KỂ hoàn cảnh bi đát, bị phản bội, bị dồn ép hay đứng trước hiểm cảnh sinh tử, MC luôn suy nghĩ và hành xử chân thực đúng với bản nguyên nhân tính đã thiết lập trong dữ liệu cứng.
================</luat_cam_hac_hoa_+qui_tac_tinh_cach_mc>
</qui_tac_tinh_cach_mc>
${buildMcCanonKnowledgeIsolationRule(worldConfig)}
`;
}

export function buildHardMcPersonalityPromptBlock(
    worldConfig?: WorldSettings | null,
    mcName?: string
): string {
    const resolved = resolveHardMcPersonality(worldConfig);
    const resolvedName = mcName?.trim() || worldConfig?.playerName?.trim() || "Nhân vật chính";
    const resolvedTrait = resolved.combined || "Kiên định, lý trí và có nguyên tắc ứng xử rõ ràng";

    return `
<khoa_tinh_cach_mc_hien_tai>
   <luat_xac_dinh_tinh_cach_cung_+khoa_tinh_cach_mc_hien_tai>================
- Nhân vật chính hiện tại: "${resolvedName}".
- Tính cách cứng trong dữ liệu hiện có: "${resolvedTrait}".
- LỆNH BẮT BUỘC CHO MỌI CHẾ ĐỘ (KỂ CHUYỆN, ĐỐI THOẠI, TÙ NHÂN, PRESET, GỢI Ý):
  1. Tập trung vào "${resolvedTrait}" — ĐÂY LÀ TÍNH CÁCH BẢN NGUYÊN THẬT CỦA ${resolvedName}, xuất phát từ chính suy nghĩ, cảm xúc và phản xạ cơ bản bên trong con người ${resolvedName}.
  2. CẤM TUYỆT ĐỐI biến tính cách mới thành "diễn xuất", "đóng kịch", "giả vờ" hay "vỏ bọc" để che đậy tính cách cũ; không bẻ lái nội tâm ${resolvedName} về nét tính cách cũ trong lịch sử các lượt trước.
  3. CẤM AI tự ý thêm nét tính cách mới ngoài dữ liệu cứng; đồng thời CẤM mô tả vặn vẹo suy nghĩ, hành động theo hướng hắc hoá hay chống đối xã hội.
================</luat_xac_dinh_tinh_cach_cung_+khoa_tinh_cach_mc_hien_tai>
</khoa_tinh_cach_mc_hien_tai>
`;
}
