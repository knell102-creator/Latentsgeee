import React from 'react';
import * as GameTemplates from '../../../templates';
import { Item, KnowledgeBase } from '../../../types';
import {
    calculateItemSkillStatsByRealm,
    fallbackMatchCombatSkillForItem,
    formatItemCombatEffectSummary,
    resolveItemCombatSkill
} from '../../../utils/itemCombatScalingUtils';
import { formatNumberDot } from '../../../utils/combatDataSanitizer';
import { getItemCombatUsesInfo } from '../../../utils/combatItemExecutionHelper';

interface ItemCombatSkillBoxProps {
    item: Item;
    kb: KnowledgeBase;
}

export const ItemCombatSkillBox: React.FC<ItemCombatSkillBoxProps> = ({ item, kb }) => {
    if (!item || item.category === GameTemplates.ItemCategory.EQUIPMENT) {
        return null;
    }

    const binding = item.combatSkillBinding;
    if (!binding) {
        return (
            <div className="bg-slate-900/50 border border-slate-700/70 rounded-lg p-3 space-y-1">
                <div className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Kỹ năng chiến đấu vật phẩm
                </div>
                <p className="text-xs text-slate-400 italic">
                    Vật phẩm chưa được chuẩn hóa kỹ năng chiến đấu (sẽ tự động đánh giá ở bước Chuẩn hóa thực lực).
                </p>
            </div>
        );
    }

    const combatSkill =
        resolveItemCombatSkill(binding.coreSkillName) ||
        fallbackMatchCombatSkillForItem(item);
    const metrics = calculateItemSkillStatsByRealm(item, combatSkill, kb);
    const liveScaledSummary = formatItemCombatEffectSummary(item, combatSkill, metrics);
    const usesInfo = getItemCombatUsesInfo(item);

    const renderPrimaryMetricRow = () => {
        switch (metrics.effectCategory) {
            case 'SHIELD':
                return (
                    <>
                        <div className="flex justify-between text-xs">
                            <span className="text-gray-400">Giá trị Lá chắn / Hộ thể:</span>
                            <span className="font-bold text-cyan-300">+{formatNumberDot(metrics.scaledPower)} HP</span>
                        </div>
                        <div className="flex justify-between text-xs">
                            <span className="text-gray-400">Thời gian duy trì:</span>
                            <span className="font-semibold text-gray-200">{metrics.scaledDurationSec || 5} giây</span>
                        </div>
                    </>
                );
            case 'HEAL_HP':
                return (
                    <div className="flex justify-between text-xs">
                        <span className="text-gray-400">Lượng Sinh Lực hồi phục:</span>
                        <span className="font-bold text-emerald-400">+{formatNumberDot(metrics.scaledPower)} HP</span>
                    </div>
                );
            case 'HEAL_MP':
                return (
                    <div className="flex justify-between text-xs">
                        <span className="text-gray-400">Lượng Linh Lực hồi phục:</span>
                        <span className="font-bold text-sky-400">+{formatNumberDot(metrics.scaledPower)} MP</span>
                    </div>
                );
            case 'DRAIN':
                return (
                    <div className="flex justify-between text-xs">
                        <span className="text-gray-400">Sát thương & Hút máu:</span>
                        <span className="font-bold text-rose-400">{formatNumberDot(metrics.scaledPower)} HP</span>
                    </div>
                );
            case 'DAMAGE':
                return (
                    <div className="flex justify-between text-xs">
                        <span className="text-gray-400">Sát thương ước tính:</span>
                        <span className="font-bold text-red-400">{formatNumberDot(metrics.scaledPower)}</span>
                    </div>
                );
            case 'SUMMON':
                return (
                    <>
                        <div className="flex justify-between text-xs">
                            <span className="text-gray-400">Sinh lực đệ tử triệu hồi:</span>
                            <span className="font-bold text-purple-300">{formatNumberDot(metrics.summonHp || 100)} HP (x2)</span>
                        </div>
                        <div className="flex justify-between text-xs">
                            <span className="text-gray-400">Công kích mỗi đệ tử:</span>
                            <span className="font-bold text-orange-300">{formatNumberDot(metrics.summonAtk || 10)} ATK</span>
                        </div>
                    </>
                );
            case 'DEBUFF':
            default:
                return (
                    <>
                        {metrics.scaledPower > 0 && (
                            <div className="flex justify-between text-xs">
                                <span className="text-gray-400">Sát thương độc / giây:</span>
                                <span className="font-bold text-purple-300">{formatNumberDot(metrics.scaledPower)}</span>
                            </div>
                        )}
                        <div className="flex justify-between text-xs">
                            <span className="text-gray-400">Thời gian hiệu lực:</span>
                            <span className="font-semibold text-gray-200">{metrics.scaledDurationSec || 3} giây</span>
                        </div>
                    </>
                );
        }
    };

    return (
        <div className="space-y-2.5 bg-indigo-950/35 border border-indigo-500/40 p-3 rounded-lg">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-indigo-500/30 pb-2">
                <h4 className="font-semibold text-indigo-300 text-sm uppercase tracking-wide">
                    Kỹ năng chiến đấu vật phẩm
                </h4>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-900/70 text-cyan-200 border border-indigo-400/40">
                    {combatSkill.name}
                </span>
            </div>

            <div className="space-y-1 text-xs text-gray-200 leading-relaxed">
                <p>{binding.aiEffectSummary}</p>
                <p className="text-amber-200/90 italic">{liveScaledSummary}</p>
            </div>

            <div className="pt-2 border-t border-indigo-500/20 space-y-1.5">
                <div className="text-[11px] font-semibold text-indigo-200">
                    Hiệu quả quy đổi ({metrics.resolvedRealm} - {item.rarity || 'Phổ Thông'}):
                </div>
                {renderPrimaryMetricRow()}
                <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Số lần dùng (món hiện tại):</span>
                    <span className="font-semibold text-emerald-300">
                        {usesInfo.remainingUses} / {usesInfo.maxUsesPerItem} lần
                    </span>
                </div>
                <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Tổng lượt còn lại (x{usesInfo.quantity}):</span>
                    <span className="font-semibold text-amber-300">
                        {usesInfo.totalRemainingActivations} lần (0 MP)
                    </span>
                </div>
                <div className="flex justify-between text-xs">
                    <span className="text-gray-400">Thời gian hồi sử dụng:</span>
                    <span className="text-gray-200">{metrics.cooldownSec} giây</span>
                </div>
            </div>
        </div>
    );
};

export default ItemCombatSkillBox;
