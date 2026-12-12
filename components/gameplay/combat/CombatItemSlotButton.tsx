import React from 'react';
import { Item } from '../../../types';
import { getItemCombatUsesInfo } from '../../../utils/combatItemExecutionHelper';

interface CombatItemSlotButtonProps {
    selectedItem: Item | null;
    cooldownMs: number;
    maxCooldownMs: number;
    gcdMs: number;
    onTrigger: () => void;
    onOpenSelectModal: () => void;
}

export const CombatItemSlotButton: React.FC<CombatItemSlotButtonProps> = ({
    selectedItem,
    cooldownMs,
    maxCooldownMs,
    gcdMs,
    onTrigger,
    onOpenSelectModal
}) => {
    const usesInfo = selectedItem ? getItemCombatUsesInfo(selectedItem) : null;
    const isDisabled = !selectedItem || cooldownMs > 0 || gcdMs > 0;
    const coreLabel = selectedItem?.combatSkillBinding?.coreSkillName
        ? selectedItem.combatSkillBinding.coreSkillName.replace(/^combat\s+/i, '').trim()
        : '';

    const cdRatio = maxCooldownMs > 0 ? Math.min(100, (cooldownMs / maxCooldownMs) * 100) : 0;

    return (
        <div className="relative">
            <button
                type="button"
                className={`w-16 h-16 rounded-full bg-gray-900/50 text-gray-100 font-bold text-[9px] sm:text-[10px] border-2 shadow-lg transition-all relative overflow-hidden flex flex-col items-center justify-center text-center px-1 leading-tight backdrop-blur-[4px] ${
                    !selectedItem
                        ? 'border-emerald-500/40 text-emerald-200/80 hover:border-emerald-400 active:scale-90'
                        : isDisabled
                          ? 'border-gray-700 opacity-60'
                          : 'border-emerald-400/80 active:bg-emerald-950 active:scale-90 active:border-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                }`}
                onPointerDown={(e) => {
                    e.stopPropagation();
                    if (!selectedItem) {
                        onOpenSelectModal();
                        return;
                    }
                    if (gcdMs <= 0 && cooldownMs <= 0) {
                        onTrigger();
                    }
                }}
                onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    onOpenSelectModal();
                }}
                title={
                    selectedItem
                        ? `${selectedItem.name} (${coreLabel || 'Kỹ năng vật phẩm'}) - Còn ${usesInfo?.remainingUses}/${usesInfo?.maxUsesPerItem} lần (x${usesInfo?.quantity})`
                        : 'Chọn vật phẩm cho Ô 3'
                }
            >
                {selectedItem ? (
                    <>
                        <span className="relative z-10 line-clamp-2 drop-shadow-md text-emerald-100">
                            {selectedItem.name}
                        </span>
                        {usesInfo && (
                            <span className="relative z-10 mt-0.5 px-1 rounded bg-emerald-950/85 border border-emerald-500/40 text-[8px] text-emerald-300 font-mono">
                                {usesInfo.remainingUses}/{usesInfo.maxUsesPerItem}•x{usesInfo.quantity}
                            </span>
                        )}
                    </>
                ) : (
                    <span className="relative z-10 flex flex-col items-center gap-0.5 text-[9px] text-emerald-200">
                        <span className="text-sm leading-none">🎒</span>
                        <span>Vật phẩm</span>
                    </span>
                )}

                {cooldownMs > 0 && (
                    <>
                        <div
                            className="absolute bottom-0 left-0 w-full bg-black/65 pointer-events-none"
                            style={{ height: `${cdRatio}%` }}
                        />
                        <div className="absolute inset-0 flex items-center justify-center font-bold text-white z-20 text-xs drop-shadow-md">
                            {(cooldownMs / 1000).toFixed(1)}
                        </div>
                    </>
                )}

                {gcdMs > 0 && cooldownMs <= 0 && selectedItem && (
                    <div className="absolute inset-0 bg-emerald-500/20 rounded-full flex items-center justify-center z-20">
                        <div className="w-12 h-12 border-2 border-emerald-500/50 border-t-emerald-400 rounded-full animate-spin" />
                    </div>
                )}
            </button>

            <div
                onClick={(e) => {
                    e.stopPropagation();
                    onOpenSelectModal();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute -top-1 -right-1 bg-gray-800 rounded-full w-6 h-6 flex items-center justify-center border border-emerald-500/60 text-[10px] cursor-pointer hover:bg-gray-700 shadow-md"
                title="Đổi vật phẩm ở ô 3"
            >
                🔄
            </div>
        </div>
    );
};

export default CombatItemSlotButton;
