import * as GameTemplates from '../templates';
import { Item, KnowledgeBase, OfflineCombatSkill } from '../types';
import { RARITY_MULTIPLIERS } from '../services/ItemStatService';
import { calculateRealmBaseStats } from './statsCalculationUtils';
import { ensureValidOrLowestRealm } from './realmUtils';
import { isSpecialTrioSkill } from '../src/utils/combatSkillAnimations';
import { formatNumberDot } from './combatDataSanitizer';

export type ItemCombatEffectCategory =
    | 'SHIELD'
    | 'DAMAGE'
    | 'DRAIN'
    | 'HEAL_HP'
    | 'HEAL_MP'
    | 'SUMMON'
    | 'DEBUFF';

export interface CalculatedItemCombatMetrics {
    resolvedRealm: string;
    rarityMult: number;
    effectCategory: ItemCombatEffectCategory;
    scaledPower: number;
    scaledDurationSec?: number;
    summonHp?: number;
    summonAtk?: number;
    cooldownSec: number;
    effectLabel: string;
}

/**
 * Quét toàn bộ vật phẩm phi trang bị trong túi đồ chưa được gán kỹ năng chiến đấu.
 */
export function scanUnnormalizedNonEquipItems(inventory: Item[] = []): Item[] {
    if (!Array.isArray(inventory)) return [];
    return inventory.filter(
        (item) =>
            Boolean(item) &&
            item.category !== GameTemplates.ItemCategory.EQUIPMENT &&
            (item.quantity ?? 1) > 0 &&
            !item.combatSkillBinding
    );
}

/**
 * Xác định số lần sử dụng mặc định cho 1 đơn vị vật phẩm dựa vào loại và độ hiếm (1..5 lần).
 */
export function computeDefaultItemMaxUses(item: Item): number {
    const rarityLower = (item?.rarity || 'Phổ Thông').toLowerCase();

    if (item?.category === GameTemplates.ItemCategory.POTION) {
        if (
            rarityLower.includes('cực phẩm') ||
            rarityLower.includes('thần thoại') ||
            rarityLower.includes('chí tôn')
        ) {
            return 2;
        }
        return 1;
    }

    if (rarityLower.includes('chí tôn') || rarityLower.includes('thần thoại') || rarityLower.includes('cực phẩm')) {
        return 5;
    }
    if (rarityLower.includes('quý báu')) {
        return 4;
    }
    if (rarityLower.includes('hiếm')) {
        return 3;
    }
    return 2;
}

/**
 * Tìm kỹ năng lõi trong COMBAT_MODE_SKILLS khớp tên được AI gán.
 */
export function resolveItemCombatSkill(coreSkillName?: string): OfflineCombatSkill | undefined {
    if (!coreSkillName) return undefined;
    const normalized = coreSkillName.trim().toLowerCase();
    return GameTemplates.COMBAT_MODE_SKILLS.find(
        (skill) => skill.name.trim().toLowerCase() === normalized
    );
}

/**
 * Suy đoán tên kỹ năng combat an toàn từ từ khóa tên/mô tả vật phẩm nếu AI trả về ngoài danh sách.
 */
export function fallbackMatchCombatSkillForItem(item: Item): OfflineCombatSkill {
    const text = `${item.name || ''} ${item.description || ''}`.toLowerCase();

    let targetName = 'combat Hỏa Cầu Thuật';
    if (text.includes('kim cang') || text.includes('hộ thể') || text.includes('giáp') || text.includes('thuẫn') || text.includes('phòng ngự') || text.includes('kháng')) {
        targetName = text.includes('pháp thuật') || text.includes('linh thuẫn')
            ? 'combat Linh Thuẫn Thuật'
            : 'combat Kim Cang Hộ Thể';
    } else if (text.includes('hồi phục') || text.includes('trị thương') || text.includes('hồi huyết') || text.includes('đan') || text.includes('dược') || text.includes('sinh lực')) {
        targetName = 'combat Trị Liệu Thuật';
    } else if (text.includes('lôi') || text.includes('sét') || text.includes('điện')) {
        targetName = 'combat Lạc Lôi Thuật';
    } else if (text.includes('băng') || text.includes('hàn') || text.includes('tuyết')) {
        targetName = 'combat Băng Phong Châm';
    } else if (text.includes('độc') || text.includes('hủ') || text.includes('trúng độc')) {
        targetName = 'combat Thi Độc Chú';
    } else if (text.includes('triệu hồi') || text.includes('khôi lỗi') || text.includes('hồn')) {
        targetName = 'combat Triệu Hồi Thuật';
    } else if (text.includes('choáng') || text.includes('điểm huyệt') || text.includes('trói') || text.includes('định thân')) {
        targetName = 'combat Điểm Huyệt Thuật';
    } else if (text.includes('tốc') || text.includes('thần hành') || text.includes('nhanh')) {
        targetName = 'combat Thần Hành Phù';
    } else if (text.includes('chậm') || text.includes('trì hoãn')) {
        targetName = 'combat Trì Hoãn Chú';
    }

    return resolveItemCombatSkill(targetName) || GameTemplates.COMBAT_MODE_SKILLS[1];
}

/**
 * Tính toán toàn bộ chỉ số chiến đấu của kỹ năng vật phẩm dựa theo cảnh giới riêng của vật phẩm (itemRealm) và độ hiếm.
 */
export function calculateItemSkillStatsByRealm(
    item: Item,
    combatSkill: OfflineCombatSkill,
    kb: KnowledgeBase
): CalculatedItemCombatMetrics {
    const rawRealm = item.itemRealm || kb.playerStats?.realm || 'Phàm Nhân';
    const resolvedRealm = ensureValidOrLowestRealm(rawRealm, kb);
    const realmStats = calculateRealmBaseStats(resolvedRealm, kb);

    const itemBaseHp = Math.max(100, realmStats.baseMaxSinhLuc || 100);
    const itemBaseAtk = Math.max(3, realmStats.baseSucTanCong || 3);
    const rarityKey = (item.rarity || 'Phổ Thông').toLowerCase();
    const rarityMult = RARITY_MULTIPLIERS[rarityKey] || 1;

    const skillNameLower = combatSkill.name.toLowerCase();
    const effect = combatSkill.effect;
    const cooldownSec = isSpecialTrioSkill(combatSkill) ? 15 : (combatSkill.cooldown || 10);

    const isShield =
        skillNameLower.includes('kim cang') ||
        skillNameLower.includes('linh thuẫn') ||
        effect.status === 'PROTECT' ||
        effect.status === 'SHELL' ||
        effect.status === 'COUNTER_SHIELD';

    if (isShield) {
        const scaledPower = Math.max(50, Math.round(itemBaseHp * 1.5 * rarityMult));
        const scaledDurationSec = Math.max(
            3,
            Math.round((effect.duration || 5) * (1 + (rarityMult - 1) * 0.15))
        );
        return {
            resolvedRealm,
            rarityMult,
            effectCategory: 'SHIELD',
            scaledPower,
            scaledDurationSec,
            cooldownSec,
            effectLabel: 'Lá chắn / Hộ thể'
        };
    }

    if (skillNameLower.includes('triệu hồi')) {
        const summonHp = Math.max(50, Math.round(itemBaseHp * 0.35 * rarityMult));
        const summonAtk = Math.max(5, Math.round(itemBaseAtk * 0.35 * rarityMult));
        return {
            resolvedRealm,
            rarityMult,
            effectCategory: 'SUMMON',
            scaledPower: summonAtk,
            summonHp,
            summonAtk,
            cooldownSec,
            effectLabel: 'Triệu hồi trợ chiến'
        };
    }

    if (effect.type === 'HEAL_HP' || effect.type === 'HEAL_MP') {
        const basePower = effect.basePower || 60;
        const scaledPower = Math.max(
            20,
            Math.round((basePower * (itemBaseHp / 250) + itemBaseHp * 0.25) * rarityMult)
        );
        return {
            resolvedRealm,
            rarityMult,
            effectCategory: effect.type === 'HEAL_MP' ? 'HEAL_MP' : 'HEAL_HP',
            scaledPower,
            cooldownSec,
            effectLabel: effect.type === 'HEAL_MP' ? 'Hồi phục Linh Lực' : 'Hồi phục Sinh Lực'
        };
    }

    if (effect.type === 'DRAIN_HP') {
        const basePower = effect.basePower || 30;
        const scaledPower = Math.max(
            12,
            Math.round((basePower * (itemBaseAtk / 10) + itemBaseAtk * 1.5) * rarityMult)
        );
        return {
            resolvedRealm,
            rarityMult,
            effectCategory: 'DRAIN',
            scaledPower,
            cooldownSec,
            effectLabel: 'Hút Sinh Lực'
        };
    }

    if (effect.type === 'DAMAGE_HP') {
        const basePower = effect.basePower || 30;
        const scaledPower = Math.max(
            15,
            Math.round((basePower * (itemBaseAtk / 10) + itemBaseAtk * 1.5) * rarityMult)
        );
        return {
            resolvedRealm,
            rarityMult,
            effectCategory: 'DAMAGE',
            scaledPower,
            cooldownSec,
            effectLabel: 'Sát thương'
        };
    }

    // APPLY_STATUS / STAT_DEBUFF (HASTE, SLOW, POISON, STUN)
    const baseDur = effect.duration || 3;
    const scaledDurationSec = Math.max(2, Math.round(baseDur * (1 + (rarityMult - 1) * 0.1)));
    const isPoison = effect.status === 'POISON';
    const scaledPower = isPoison
        ? Math.max(8, Math.round(itemBaseAtk * 0.6 * rarityMult))
        : 0;

    return {
        resolvedRealm,
        rarityMult,
        effectCategory: 'DEBUFF',
        scaledPower,
        scaledDurationSec,
        cooldownSec,
        effectLabel: effect.status === 'HASTE' ? 'Tăng tốc' : 'Khống chế / Hiệu ứng'
    };
}

/**
 * Tạo chuỗi mô tả tóm tắt định lượng để lưu và hiển thị dưới thông số vật phẩm.
 */
export function formatItemCombatEffectSummary(
    item: Item,
    combatSkill: OfflineCombatSkill,
    metrics: CalculatedItemCombatMetrics
): string {
    const realmLabel = `${metrics.resolvedRealm} (${item.rarity || 'Phổ Thông'})`;

    switch (metrics.effectCategory) {
        case 'SHIELD':
            return `Theo cảnh giới ${realmLabel}: Tạo kết giới hộ thể hấp thụ ${formatNumberDot(metrics.scaledPower)} sát thương trong ${metrics.scaledDurationSec || 5}s.`;
        case 'HEAL_HP':
            return `Theo cảnh giới ${realmLabel}: Hồi phục ${formatNumberDot(metrics.scaledPower)} HP (${combatSkill.effect.target === 'all_allies' ? 'toàn phe ta' : 'phe ta'}).`;
        case 'HEAL_MP':
            return `Theo cảnh giới ${realmLabel}: Hồi phục ${formatNumberDot(metrics.scaledPower)} Linh Lực.`;
        case 'DRAIN':
            return `Theo cảnh giới ${realmLabel}: Gây ${formatNumberDot(metrics.scaledPower)} sát thương và hút sinh lực hồi bản thân.`;
        case 'DAMAGE':
            return `Theo cảnh giới ${realmLabel}: Gây khoảng ${formatNumberDot(metrics.scaledPower)} sát thương (${combatSkill.effect.target === 'all_enemies' ? 'diện rộng' : 'đơn mục tiêu'}).`;
        case 'SUMMON':
            return `Theo cảnh giới ${realmLabel}: Triệu hồi 2 đệ tử trợ chiến (${formatNumberDot(metrics.summonHp || 100)} HP, ${formatNumberDot(metrics.summonAtk || 10)} ATK).`;
        case 'DEBUFF':
        default: {
            if (combatSkill.effect.status === 'POISON') {
                return `Theo cảnh giới ${realmLabel}: Gây trúng độc ${formatNumberDot(metrics.scaledPower)} sát thương/giây trong ${metrics.scaledDurationSec || 5}s.`;
            }
            if (combatSkill.effect.status === 'HASTE') {
                return `Theo cảnh giới ${realmLabel}: Tăng tốc độ di chuyển trong ${metrics.scaledDurationSec || 5}s.`;
            }
            if (combatSkill.effect.status === 'STUN') {
                return `Theo cảnh giới ${realmLabel}: Làm choáng bất động mục tiêu trong ${metrics.scaledDurationSec || 2}s.`;
            }
            return `Theo cảnh giới ${realmLabel}: Áp dụng hiệu ứng ${combatSkill.name.replace(/^combat\s+/i, '')} trong ${metrics.scaledDurationSec || 3}s.`;
        }
    }
}
