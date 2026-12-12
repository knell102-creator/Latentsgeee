import * as GameTemplates from '../templates';
import { Item, KnowledgeBase } from '../types';
import { getItemCombatUsesInfo } from './combatItemExecutionHelper';
import {
    calculateItemSkillStatsByRealm,
    fallbackMatchCombatSkillForItem,
    formatItemCombatEffectSummary,
    resolveItemCombatSkill
} from './itemCombatScalingUtils';

export interface NeonCombatItemDisplayInfo {
    coreSkillName: string;
    shortSkillLabel: string;
    summaryLine: string;
    usesBadge: string;
    actionText: string;
    remainingUses: number;
    maxUsesPerItem: number;
    quantity: number;
}

/**
 * Lọc danh sách vật phẩm có thể dùng trong tab Vật Phẩm của Neon Classic:
 * Bao gồm toàn bộ vật phẩm phi trang bị đã chuẩn hóa combatSkillBinding hoặc Potion còn số lượng > 0.
 */
export function getClassicCombatUsableItems(inventory: Item[] = []): Item[] {
    if (!Array.isArray(inventory)) return [];
    return inventory.filter(
        (item) =>
            Boolean(item) &&
            item.category !== GameTemplates.ItemCategory.EQUIPMENT &&
            (item.quantity ?? 0) > 0 &&
            (Boolean(item.combatSkillBinding) || item.category === GameTemplates.ItemCategory.POTION)
    );
}

/**
 * Lấy mô tả kỹ năng, chỉ số quy đổi theo itemRealm và chuỗi hành động chuẩn hóa cho Neon Classic.
 */
export function getNeonCombatItemDisplayInfo(
    item: Item,
    kb: KnowledgeBase
): NeonCombatItemDisplayInfo {
    const binding = item.combatSkillBinding;
    const combatSkill =
        resolveItemCombatSkill(binding?.coreSkillName) ||
        fallbackMatchCombatSkillForItem(item);

    const metrics = calculateItemSkillStatsByRealm(item, combatSkill, kb);
    const usesInfo = getItemCombatUsesInfo(item);
    const shortSkillLabel = combatSkill.name.replace(/^combat\s+/i, '').trim();
    const summaryLine =
        binding?.scaledDescription ||
        formatItemCombatEffectSummary(item, combatSkill, metrics);

    const usesBadge = `${usesInfo.remainingUses}/${usesInfo.maxUsesPerItem} • x${usesInfo.quantity}`;
    const actionText = `Sử dụng vật phẩm [${item.name}] kích hoạt kỹ năng ${combatSkill.name} (${summaryLine})`;

    return {
        coreSkillName: combatSkill.name,
        shortSkillLabel,
        summaryLine,
        usesBadge,
        actionText,
        remainingUses: usesInfo.remainingUses,
        maxUsesPerItem: usesInfo.maxUsesPerItem,
        quantity: usesInfo.quantity
    };
}
