import * as GameTemplates from '../templates';
import { Item, KnowledgeBase, OfflineCombatSkill } from '../types';
import { callGeminiAPI } from './apiService';
import {
    calculateItemSkillStatsByRealm,
    computeDefaultItemMaxUses,
    fallbackMatchCombatSkillForItem,
    formatItemCombatEffectSummary,
    resolveItemCombatSkill
} from '../utils/itemCombatScalingUtils';

export interface ItemCombatNormalizationOutcome {
    updatedBindings: Record<string, GameTemplates.ItemCombatSkillBinding>;
    modelUsed: string;
    executionTimeMs: number;
}

interface ParsedItemSkillXmlRow {
    id: string;
    coreSkillName: string;
    aiEffectSummary: string;
    suggestedMaxUses?: number;
}

function parseXmlItemNormalization(text: string): ParsedItemSkillXmlRow[] {
    const rows: ParsedItemSkillXmlRow[] = [];
    const blockRegex = /<vat_pham>([\s\S]*?)<\/vat_pham>/gi;
    let match: RegExpExecArray | null;

    while ((match = blockRegex.exec(text)) !== null) {
        const block = match[1];
        const idMatch = /<id>([\s\S]*?)<\/id>/i.exec(block);
        const skillMatch = /<ten_ky_nang>([\s\S]*?)<\/ten_ky_nang>/i.exec(block);
        const descMatch = /<mo_ta_tac_dung>([\s\S]*?)<\/mo_ta_tac_dung>/i.exec(block);
        const usesMatch = /<so_lan_dung>([\s\S]*?)<\/so_lan_dung>/i.exec(block);

        if (idMatch && skillMatch) {
            const parsedUses = usesMatch ? parseInt(usesMatch[1].trim(), 10) : NaN;
            rows.push({
                id: idMatch[1].trim(),
                coreSkillName: skillMatch[1].trim(),
                aiEffectSummary: descMatch ? descMatch[1].trim() : '',
                suggestedMaxUses: Number.isFinite(parsedUses) ? Math.min(5, Math.max(1, parsedUses)) : undefined
            });
        }
    }
    return rows;
}

function matchBestSkillOrFallback(rawSkillName: string, item: Item): OfflineCombatSkill {
    const exact = resolveItemCombatSkill(rawSkillName);
    if (exact) return exact;

    const cleanRaw = rawSkillName.toLowerCase().replace(/^combat\s+/i, '').trim();
    if (cleanRaw) {
        const fuzzy = GameTemplates.COMBAT_MODE_SKILLS.find((skill) => {
            const cleanTarget = skill.name.toLowerCase().replace(/^combat\s+/i, '').trim();
            return cleanTarget.includes(cleanRaw) || cleanRaw.includes(cleanTarget);
        });
        if (fuzzy) return fuzzy;
    }

    return fallbackMatchCombatSkillForItem(item);
}

/**
 * Gọi AI ('combat' động) đánh giá và gán kỹ năng chiến đấu trong COMBAT_MODE_SKILLS cho các vật phẩm phi trang bị,
 * sau đó tính toán chỉ số thực tế theo đúng cảnh giới riêng của từng vật phẩm.
 */
export async function normalizeNonEquipmentItemsApi(
    kb: KnowledgeBase,
    items: Item[]
): Promise<ItemCombatNormalizationOutcome> {
    const startTime = Date.now();
    if (!items || items.length === 0) {
        return { updatedBindings: {}, modelUsed: '', executionTimeMs: 0 };
    }

    // Nhóm vật phẩm giống nhau (cùng tên + loại + mô tả) để tiết kiệm token
    const groupMap = new Map<string, Item[]>();
    for (const item of items) {
        if (!item || item.category === GameTemplates.ItemCategory.EQUIPMENT) continue;
        const groupKey = `${item.name.trim().toLowerCase()}|${item.category}|${(item.description || '').trim().toLowerCase()}`;
        const existing = groupMap.get(groupKey);
        if (existing) {
            existing.push(item);
        } else {
            groupMap.set(groupKey, [item]);
        }
    }

    if (groupMap.size === 0) {
        return { updatedBindings: {}, modelUsed: '', executionTimeMs: 0 };
    }

    const representativeItems = Array.from(groupMap.values()).map((group) => group[0]);
    const itemPayload = representativeItems.map((it) => ({
        id: it.id,
        name: it.name,
        category: it.category,
        description: it.description,
        itemRealm: it.itemRealm || kb.playerStats?.realm || 'Phàm Nhân'
    }));

    const combatSkillsReference = GameTemplates.COMBAT_MODE_SKILLS.map((cs) => ({
        name: cs.name,
        description: cs.description
    }));

    const prompt = `<he_thong_chuan_hoa_vat_pham>
<nhiem_vu_+he_thong_chuan_hoa_vat_pham>
================
Bạn là Trình điều phối Vật phẩm Chiến đấu. Hãy phân tích danh sách vật phẩm phi trang bị trong túi đồ và ánh xạ mỗi vật phẩm với ĐÚNG MỘT kỹ năng phù hợp nhất từ COMBAT_MODE_SKILLS dựa trên tên, loại và mô tả công dụng gốc.
================
</nhiem_vu_+he_thong_chuan_hoa_vat_pham>

<danh_sach_vat_pham_+he_thong_chuan_hoa_vat_pham>
================
${JSON.stringify(itemPayload, null, 2)}
================
</danh_sach_vat_pham_+he_thong_chuan_hoa_vat_pham>

<danh_sach_combat_skills_+he_thong_chuan_hoa_vat_pham>
================
${JSON.stringify(combatSkillsReference, null, 2)}
================
</danh_sach_combat_skills_+he_thong_chuan_hoa_vat_pham>

<quy_tac_anh_xa_+he_thong_chuan_hoa_vat_pham>
<luat_tuong_ung_ngu_nghia_+quy_tac_anh_xa_+he_thong_chuan_hoa_vat_pham>
================
- Phù chú phòng ngự/giáp/hộ thể (VD: Kim Cang Phù) -> ưu tiên "combat Kim Cang Hộ Thể" hoặc "combat Linh Thuẫn Thuật".
- Đan dược hồi máu/linh dược trị thương -> "combat Trị Liệu Thuật", "combat Đại Trị Liệu Thuật", hoặc "combat Từ Hàng Phổ Độ".
- Độc vật/bùa làm chậm/định thân -> "combat Thi Độc Chú", "combat Trì Hoãn Chú", hoặc "combat Điểm Huyệt Thuật".
- Bùa/vật phẩm công kích Lôi/Hỏa/Băng/Kiếm khí -> chọn kỹ năng tấn công cùng thuộc tính (VD: "combat Lạc Lôi Thuật", "combat Hỏa Cầu Thuật", "combat Băng Phong Châm"...).
- Khôi lỗi/bùa triệu hồi -> "combat Triệu Hồi Thuật".
- Nguyên liệu/tạp vật/vật phẩm khác -> chọn kỹ năng có thuộc tính gần nhất với chất liệu hoặc tính chất mô tả của vật phẩm.
- BẮT BUỘC sử dụng chính xác tên kỹ năng trong danh sách COMBAT_MODE_SKILLS ở trên.
================
</luat_tuong_ung_ngu_nghia_+quy_tac_anh_xa_+he_thong_chuan_hoa_vat_pham>
<luat_dau_ra_xml_+quy_tac_anh_xa_+he_thong_chuan_hoa_vat_pham>
================
BẮT BUỘC chỉ trả về duy nhất khối XML bọc bởi thẻ <ket_qua_chuan_hoa_vat_pham>...</ket_qua_chuan_hoa_vat_pham>, không bọc markdown, không giải thích thêm.

Cấu trúc XML bắt buộc:
<ket_qua_chuan_hoa_vat_pham>
  <vat_pham>
    <id>id_vat_pham</id>
    <ten_ky_nang>ten_chinh_xac_trong_COMBAT_MODE_SKILLS</ten_ky_nang>
    <so_lan_dung>so_nguyen_tu_1_den_5_phu_hop_loai_vat_pham</so_lan_dung>
    <mo_ta_tac_dung>1 câu tiếng Việt ngắn gọn giải thích tác dụng của vật phẩm khi kích hoạt trong chiến đấu</mo_ta_tac_dung>
  </vat_pham>
</ket_qua_chuan_hoa_vat_pham>
================
</luat_dau_ra_xml_+quy_tac_anh_xa_+he_thong_chuan_hoa_vat_pham>
</quy_tac_anh_xa_+he_thong_chuan_hoa_vat_pham>
</he_thong_chuan_hoa_vat_pham>`;

    let parsedRows: ParsedItemSkillXmlRow[] = [];
    let modelUsed = '';

    try {
        const result = await callGeminiAPI(
            prompt,
            undefined,
            'combat',
            undefined,
            'Bạn là hệ thống ánh xạ kỹ năng vật phẩm game. BẮT BUỘC chỉ trả về khối XML <ket_qua_chuan_hoa_vat_pham>...</ket_qua_chuan_hoa_vat_pham>.',
            false,
            'text/plain',
            undefined,
            undefined,
            'Chuẩn hóa kỹ năng chiến đấu cho vật phẩm túi đồ',
            undefined,
            false
        );
        modelUsed = result.modelUsed || '';
        parsedRows = parseXmlItemNormalization(result.text || '');
    } catch (error) {
        console.error('[ItemCombatNormalization] Lỗi gọi AI đánh giá vật phẩm, chuyển sang fallback cơ học:', error);
    }

    const rowByRepId = new Map<string, ParsedItemSkillXmlRow>();
    parsedRows.forEach((row) => {
        if (row.id) rowByRepId.set(row.id.trim(), row);
    });

    const updatedBindings: Record<string, GameTemplates.ItemCombatSkillBinding> = {};

    for (const group of groupMap.values()) {
        const rep = group[0];
        const aiRow = rowByRepId.get(rep.id);
        const matchedSkill = aiRow
            ? matchBestSkillOrFallback(aiRow.coreSkillName, rep)
            : fallbackMatchCombatSkillForItem(rep);

        for (const item of group) {
            const metrics = calculateItemSkillStatsByRealm(item, matchedSkill, kb);
            const scaledDescription = formatItemCombatEffectSummary(item, matchedSkill, metrics);
            const aiSummary =
                aiRow?.aiEffectSummary ||
                `Kích hoạt sức mạnh của ${item.name} thi triển ${matchedSkill.name.replace(/^combat\s+/i, '')}.`;
            const maxUsesPerItem = aiRow?.suggestedMaxUses ?? computeDefaultItemMaxUses(item);

            updatedBindings[item.id] = {
                coreSkillName: matchedSkill.name,
                aiEffectSummary: aiSummary,
                scaledDescription,
                scaledPower: metrics.scaledPower,
                scaledDurationSec: metrics.scaledDurationSec,
                cooldownSec: metrics.cooldownSec,
                normalizedAtRealm: metrics.resolvedRealm,
                maxUsesPerItem,
                remainingUses: maxUsesPerItem
            };
        }
    }

    return {
        updatedBindings,
        modelUsed,
        executionTimeMs: Date.now() - startTime
    };
}
