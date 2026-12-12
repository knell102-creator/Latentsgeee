import React from 'react';
import Modal from '../../ui/Modal';
import { Item, KnowledgeBase } from '../../../types';
import { getItemCombatUsesInfo } from '../../../utils/combatItemExecutionHelper';
import {
    calculateItemSkillStatsByRealm,
    fallbackMatchCombatSkillForItem,
    formatItemCombatEffectSummary,
    resolveItemCombatSkill
} from '../../../utils/itemCombatScalingUtils';

interface CombatItemSelectModalProps {
    isOpen: boolean;
    items: Item[];
    kb: KnowledgeBase;
    selectedItemId: string | null;
    onSelect: (item: Item) => void;
    onClearSlot: () => void;
    onClose: () => void;
}

export const CombatItemSelectModal: React.FC<CombatItemSelectModalProps> = ({
    isOpen,
    items,
    kb,
    selectedItemId,
    onSelect,
    onClearSlot,
    onClose
}) => {
    if (!isOpen) return null;

    return (
        <Modal isOpen={true} onClose={onClose} title="Chọn vật phẩm cho ô chiến đấu (Ô 3)">
            <div className="p-4 space-y-3 max-h-[65vh] overflow-y-auto">
                {items.length === 0 ? (
                    <p className="text-xs text-gray-400 italic text-center py-6">
                        Chưa có vật phẩm phi trang bị nào khả dụng hoặc đã chuẩn hóa kỹ năng chiến đấu trong túi đồ.
                    </p>
                ) : (
                    <div className="space-y-2">
                        {items.map((item) => {
                            const binding = item.combatSkillBinding;
                            const matchedSkill =
                                resolveItemCombatSkill(binding?.coreSkillName) ||
                                fallbackMatchCombatSkillForItem(item);
                            const metrics = calculateItemSkillStatsByRealm(item, matchedSkill, kb);
                            const usesInfo = getItemCombatUsesInfo(item);
                            const isSelected = selectedItemId === item.id;
                            const effectDesc =
                                binding?.scaledDescription ||
                                formatItemCombatEffectSummary(item, matchedSkill, metrics);

                            return (
                                <button
                                    key={item.id}
                                    type="button"
                                    className={`w-full p-3 rounded-md text-left flex justify-between items-start gap-2 border transition-colors ${
                                        isSelected
                                            ? 'bg-emerald-900/50 border-emerald-400 ring-1 ring-emerald-400/50'
                                            : 'bg-emerald-950/35 border-emerald-600/50 hover:bg-emerald-900/40'
                                    }`}
                                    onClick={() => {
                                        onSelect(item);
                                        onClose();
                                    }}
                                >
                                    <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="font-bold text-emerald-200 text-sm">
                                                {item.name} (x{usesInfo.quantity})
                                            </span>
                                            <span className="text-[10px] bg-emerald-900/70 text-emerald-100 px-1.5 py-0.5 rounded">
                                                {metrics.resolvedRealm}
                                            </span>
                                            {isSelected && (
                                                <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-400/40 px-1.5 py-0.5 rounded">
                                                    Đang gắn
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[11px] text-cyan-300 mt-0.5 font-medium">
                                            Lõi: {matchedSkill.name} • Lượt: {usesInfo.remainingUses}/{usesInfo.maxUsesPerItem}
                                        </div>
                                        <div className="text-xs text-gray-300 break-words whitespace-normal leading-relaxed mt-1">
                                            {effectDesc}
                                        </div>
                                    </div>
                                    <div className="text-xs text-gray-300 whitespace-nowrap ml-2 bg-gray-900 px-2 py-1 rounded flex-shrink-0">
                                        Hồi: {metrics.cooldownSec}s
                                    </div>
                                </button>
                            );
                        })}
                    </div>
                )}

                <div className="flex justify-between items-center gap-2 pt-3 border-t border-gray-700">
                    {selectedItemId ? (
                        <button
                            type="button"
                            onClick={() => {
                                onClearSlot();
                                onClose();
                            }}
                            className="px-3 py-1.5 rounded text-xs font-semibold bg-rose-950/60 hover:bg-rose-900/70 text-rose-200 border border-rose-500/40"
                        >
                            Tháo vật phẩm khỏi ô 3
                        </button>
                    ) : (
                        <span />
                    )}
                    <button
                        type="button"
                        onClick={onClose}
                        className="px-3 py-1.5 rounded text-xs font-semibold bg-gray-800 hover:bg-gray-700 text-gray-200 border border-gray-600"
                    >
                        Đóng
                    </button>
                </div>
            </div>
        </Modal>
    );
};

export default CombatItemSelectModal;
