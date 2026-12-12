// /services/ai/PromptLayeringService.ts
import { resolveHardMcPersonality } from '../../prompts/mcPersonalityRules';

export const buildLayeredPrompt = (isCustom: boolean, customBio: string, originalWorkData: any, toneSettings: any) => {
    const { combined } = resolveHardMcPersonality(originalWorkData);
    const mcName = originalWorkData?.playerName?.trim() || "MC";
    const resolvedPersonality = combined || (typeof originalWorkData?.bio === 'string' ? originalWorkData.bio.trim() : '') || (isCustom ? customBio : '') || "Kiên định, lý trí";

    // Layer 1: System (Immutable Rule)
    const layer1 = `--- LAYER 1: SYSTEM (IMMUTABLE RULE) ---
<luat_khoa_tinh_cach_layer1_+layered_perspective_prompt>================
BẮT BUỘC: Tính cách cứng hiện tại của nhân vật chính (${mcName}) trong dữ liệu là: "${resolvedPersonality}".
Đây là BẢN NGUYÊN THẬT xuất phát từ chính suy nghĩ cơ bản của ${mcName}. KHÔNG ĐƯỢC PHÉP coi đây là "diễn xuất/vỏ bọc" để che đậy tính cách cũ, và CẤM vặn vẹo suy nghĩ, hành động sang hướng hắc hoá hay chống đối xã hội dù bối cảnh, lịch sử các lượt trước hay tông màu câu chuyện có biến động.
================</luat_khoa_tinh_cach_layer1_+layered_perspective_prompt>`;

    // Layer 2: Data (Cleaned)
    const characterCore = resolvedPersonality;
    const layer2 = `--- LAYER 2: CHARACTER DATA (HARD DATA LOCK) ---
Dữ liệu tính cách bản nguyên hiện tại của ${mcName}: ${characterCore}
BẮT BUỘC CHO CẢ MC VÀ NPC: Phải để ${mcName} và từng NPC trong dữ liệu (<khoa_tinh_cach_npc_hien_tai> / contextNpcs) suy nghĩ thật và hành động thật theo 100% tính cách bản nguyên hiện có. KHÔNG tra lại lịch sử các lượt trước để níu kéo tính cách cũ, CẤM coi tính cách mới là "diễn xuất/vỏ bọc", CẤM tự thêm nét tính cách mới ngoài dữ liệu cứng, và KHÔNG sao chép dữ liệu mâu thuẫn từ file gốc (fanficwork) nếu người chơi đã thiết lập riêng.`;

    // Layer 3: Tone (Situational)
    const layer3 = `--- LAYER 3: SITUATIONAL TONE (18+) ---
Tông màu 18+: ${toneSettings?.enabled ? toneSettings.toneDescription : "Trung tính"}
BẮT BUỘC: Chỉ áp dụng tông màu này cho MÔI TRƯỜNG, TÌNH HUỐNG và PHẢN ỨNG CỦA NPC. TUYỆT ĐỐI KHÔNG áp dụng hoặc làm biến chất tính cách cứng của MC.`;

    return `${layer1}\n\n${layer2}\n\n${layer3}`;
};
