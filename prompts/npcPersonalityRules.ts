import { KnowledgeBase, PersonBase } from '../types';

export interface ResolvedNpcHardPersonality {
    id: string;
    name: string;
    roleLabel: string;
    personality: string;
}

/**
 * Chuẩn hóa chuỗi tính cách cứng hiện có của một NPC/Đạo lữ/Nô lệ/Tù nhân/Đồng hành/Chủ nhân.
 */
export function resolveHardNpcPersonality(npc?: Partial<PersonBase> | null): string {
    if (!npc) return '';
    const traits = Array.isArray(npc.personalityTraits)
        ? npc.personalityTraits.map((t) => String(t || '').trim()).filter(Boolean)
        : [];
    if (traits.length > 0) {
        return traits.join(', ');
    }
    const fallback = (npc as any).personality;
    return typeof fallback === 'string' ? fallback.trim() : '';
}

/**
 * Thu thập danh sách các NPC đang liên quan/hoạt động để thanh tra Heimdall
 * đối chiếu trực tiếp dữ liệu tính cách bản nguyên hiện có.
 */
export function collectActiveHardNpcPersonalities(
    knowledgeBase?: KnowledgeBase | null,
    maxCount: number = 25
): ResolvedNpcHardPersonality[] {
    if (!knowledgeBase) return [];

    const seenIds = new Set<string>();
    const candidates: Array<{ npc: Partial<PersonBase>; roleLabel: string; priority: number }> = [];
    const currentLocationId = knowledgeBase.currentLocationId;

    const pushCandidate = (npc: Partial<PersonBase> | null | undefined, roleLabel: string, basePriority: number) => {
        if (!npc || !npc.name) return;
        const key = npc.id || npc.name;
        if (seenIds.has(key)) return;
        const personality = resolveHardNpcPersonality(npc);
        if (!personality) return;

        seenIds.add(key);
        const atSameLocation = Boolean(currentLocationId && npc.locationId === currentLocationId);
        const reunionCounter = typeof npc.reunionCounter === 'number' ? npc.reunionCounter : 99;
        const recencyPenalty = Math.min(reunionCounter, 50);
        const priority = basePriority - (atSameLocation ? 100 : 0) + recencyPenalty;

        candidates.push({ npc, roleLabel, priority });
    };

    if (knowledgeBase.master) {
        pushCandidate(knowledgeBase.master, 'Chủ nhân', 10);
    }
    (knowledgeBase.wives || []).forEach((w) => pushCandidate(w, 'Đạo Lữ', 20));
    (knowledgeBase.slaves || []).forEach((s) => pushCandidate(s, 'Nô Lệ', 25));
    (knowledgeBase.prisoners || []).forEach((p) => pushCandidate(p, 'Tù Nhân', 25));
    (knowledgeBase.companions || []).forEach((c) => pushCandidate(c, 'Đồng Hành', 30));
    (knowledgeBase.discoveredNPCs || []).forEach((n) => pushCandidate(n, 'NPC', 40));

    candidates.sort((a, b) => a.priority - b.priority);

    return candidates.slice(0, maxCount).map((item) => ({
        id: item.npc.id || item.npc.name || '',
        name: item.npc.name || 'NPC',
        roleLabel: item.roleLabel,
        personality: resolveHardNpcPersonality(item.npc),
    }));
}

/**
 * Tạo chuỗi tóm tắt ngắn gọn danh sách tính cách cứng của NPC để nhúng vào quy trình Heimdall trong <thinking>.
 */
export function buildNpcHeimdallSummaryLine(knowledgeBase?: KnowledgeBase | null): string {
    const list = collectActiveHardNpcPersonalities(knowledgeBase, 15);
    if (list.length === 0) {
        return 'Đối chiếu trực tiếp trường personality của từng NPC xuất hiện trong contextNpcs / dữ liệu hiện tại.';
    }
    return list.map((item) => `${item.name} (${item.roleLabel}): [${item.personality}]`).join(' | ');
}

/**
 * Khối XML khóa cứng tính cách bản nguyên NPC cho mọi chế độ kể chuyện và gợi ý.
 */
export function buildHardNpcPersonalityPromptBlock(knowledgeBase?: KnowledgeBase | null): string {
    const activeNpcs = collectActiveHardNpcPersonalities(knowledgeBase, 20);

    const npcLines = activeNpcs.length > 0
        ? activeNpcs
            .map((item) => `  + ${item.name} (${item.roleLabel}): "${item.personality}"`)
            .join('\n')
        : '  + Đối chiếu trực tiếp trường personality của từng NPC trong dữ liệu hiện tại (<data>/contextNpcs).';

    return `
<khoa_tinh_cach_npc_hien_tai>
   <luat_xac_dinh_tinh_cach_cung_npc_+khoa_tinh_cach_npc_hien_tai>================
- Dữ liệu tính cách cứng hiện có của các NPC:
${npcLines}
- LỆNH BẮT BUỘC CHO MỌI CHẾ ĐỘ (ÁP DỤNG NHƯ QUY TRÌNH THẨM ĐỊNH CỦA MC):
  1. Mỗi tính cách cứng ghi trong dữ liệu hiện tại là TÍNH CÁCH BẢN NGUYÊN THẬT của NPC đó, xuất phát từ chính suy nghĩ, cảm xúc, động cơ và phản xạ cơ bản của nhân vật.
  2. CẤM TUYỆT ĐỐI biến tính cách mới chỉnh sửa của NPC thành "diễn xuất", "giả vờ", "đóng kịch" hay "vỏ bọc" để kéo NPC quay về tính cách cũ ở các lượt trước (KHÔNG tra lại lịch sử cũ để níu kéo tính cách đã bị sửa).
  3. CẤM AI tự ý thêm nét tính cách mới ngoài dữ liệu cứng hiện có; đồng thời CẤM vặn vẹo suy nghĩ, lời nói và hành động của NPC sang hướng hắc hoá hay chống đối xã hội trái với bản nguyên dữ liệu cứng (trừ khi bản nguyên được thiết lập sẵn là như vậy).
================</luat_xac_dinh_tinh_cach_cung_npc_+khoa_tinh_cach_npc_hien_tai>
</khoa_tinh_cach_npc_hien_tai>
`;
}
