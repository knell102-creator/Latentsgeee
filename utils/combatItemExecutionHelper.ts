import * as GameTemplates from '../templates';
import { Item, KnowledgeBase, Skill } from '../types';
import {
    calculateItemSkillStatsByRealm,
    computeDefaultItemMaxUses,
    fallbackMatchCombatSkillForItem,
    formatItemCombatEffectSummary,
    resolveItemCombatSkill
} from './itemCombatScalingUtils';

export interface ItemCombatUsesInfo {
    remainingUses: number;
    maxUsesPerItem: number;
    quantity: number;
    totalRemainingActivations: number;
}

/**
 * Lấy thông tin số lần sử dụng còn lại của vật phẩm (tương thích ngược cả vật phẩm chưa có field mới).
 */
export function getItemCombatUsesInfo(item: Item): ItemCombatUsesInfo {
    const quantity = Math.max(0, item?.quantity ?? 0);
    const binding = item?.combatSkillBinding;
    const maxUsesPerItem = Math.max(
        1,
        binding?.maxUsesPerItem ?? computeDefaultItemMaxUses(item)
    );
    const rawRemaining =
        binding?.remainingUses !== undefined ? binding.remainingUses : maxUsesPerItem;
    const remainingUses = quantity > 0 ? Math.min(maxUsesPerItem, Math.max(1, rawRemaining)) : 0;
    const totalRemainingActivations =
        quantity > 0 ? (quantity - 1) * maxUsesPerItem + remainingUses : 0;

    return {
        remainingUses,
        maxUsesPerItem,
        quantity,
        totalRemainingActivations
    };
}

/**
 * Chuyển đổi một vật phẩm phi trang bị đã chuẩn hóa (hoặc Potion fallback) thành kỹ năng thực thi trong combat.
 * Chỉ số sức mạnh luôn lấy theo cảnh giới vật phẩm (itemRealm) thay vì chỉ số người thi triển.
 */
export function buildVirtualSkillFromItem(item: Item, kb: KnowledgeBase): Skill | null {
    if (!item || item.category === GameTemplates.ItemCategory.EQUIPMENT) return null;

    const binding = item.combatSkillBinding;
    const isPotionFallback = !binding && item.category === GameTemplates.ItemCategory.POTION;
    if (!binding && !isPotionFallback) return null;

    const combatSkill =
        resolveItemCombatSkill(binding?.coreSkillName) ||
        fallbackMatchCombatSkillForItem(item);

    const metrics = calculateItemSkillStatsByRealm(item, combatSkill, kb);
    const scaledDesc = formatItemCombatEffectSummary(item, combatSkill, metrics);
    const summaryText =
        binding?.aiEffectSummary ||
        `Kích hoạt ${item.name} thi triển ${combatSkill.name.replace(/^combat\s+/i, '')}.`;

    const isHeal = metrics.effectCategory === 'HEAL_HP' || metrics.effectCategory === 'HEAL_MP';
    const isDamage = metrics.effectCategory === 'DAMAGE' || metrics.effectCategory === 'DRAIN';

    return {
        id: `item-skill-${item.id}`,
        name: `[Vật phẩm] ${item.name}`,
        description: `${summaryText} ${scaledDesc}`,
        skillType: GameTemplates.SkillType.KHAC,
        detailedEffect: scaledDesc,
        manaCost: 0,
        damageMultiplier: 1,
        baseDamage: isDamage ? metrics.scaledPower : 0,
        healingAmount: isHeal ? metrics.scaledPower : 0,
        healingMultiplier: 1,
        cooldown: metrics.cooldownSec,
        effect: {
            ...combatSkill.effect,
            basePower: metrics.scaledPower,
            duration: metrics.scaledDurationSec ?? combatSkill.effect.duration
        },
        isTransformed: true,
        coreSkillName: combatSkill.name,
        sourceItemId: item.id,
        itemRealmOverrideStats: {
            scaledPower: metrics.scaledPower,
            scaledDurationSec: metrics.scaledDurationSec,
            effectType: combatSkill.effect.type,
            itemRealm: metrics.resolvedRealm
        }
    };
}

export interface ConsumeCombatItemResult {
    updatedInventory: Item[];
    remainingQty: number;
    remainingUses: number;
    maxUsesPerItem: number;
    consumedUnit: boolean;
    consumedItemName?: string;
}

/**
 * Trừ 1 lần sử dụng của vật phẩm trong túi đồ sau khi kích hoạt trong chiến đấu.
 * Khi remainingUses về 0 mới trừ 1 quantity và nạp lại số lần cho chiếc tiếp theo (hoặc xóa nếu hết stack).
 */
export function consumeCombatInventoryItem(
    inventory: Item[] = [],
    itemId: string
): ConsumeCombatItemResult {
    let remainingQty = 0;
    let remainingUses = 0;
    let maxUsesPerItem = 1;
    let consumedUnit = false;
    let consumedItemName: string | undefined;

    const updatedInventory: Item[] = [];
    for (const item of inventory) {
        if (item.id === itemId) {
            consumedItemName = item.name;
            const info = getItemCombatUsesInfo(item);
            maxUsesPerItem = info.maxUsesPerItem;
            const nextRemaining = info.remainingUses - 1;

            if (nextRemaining > 0) {
                remainingUses = nextRemaining;
                remainingQty = info.quantity;
                const updatedBinding = item.combatSkillBinding
                    ? {
                          ...item.combatSkillBinding,
                          maxUsesPerItem,
                          remainingUses: nextRemaining
                      }
                    : undefined;
                updatedInventory.push({
                    ...item,
                    ...(updatedBinding ? { combatSkillBinding: updatedBinding } : {})
                });
            } else {
                consumedUnit = true;
                const nextQty = info.quantity - 1;
                if (nextQty > 0) {
                    remainingQty = nextQty;
                    remainingUses = maxUsesPerItem;
                    const updatedBinding = item.combatSkillBinding
                        ? {
                              ...item.combatSkillBinding,
                              maxUsesPerItem,
                              remainingUses: maxUsesPerItem
                          }
                        : undefined;
                    updatedInventory.push({
                        ...item,
                        quantity: nextQty,
                        ...(updatedBinding ? { combatSkillBinding: updatedBinding } : {})
                    });
                } else {
                    remainingQty = 0;
                    remainingUses = 0;
                }
            }
        } else {
            updatedInventory.push(item);
        }
    }

    return {
        updatedInventory,
        remainingQty,
        remainingUses,
        maxUsesPerItem,
        consumedUnit,
        consumedItemName
    };
}
