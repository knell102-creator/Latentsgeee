import React, { useEffect, useMemo, useState } from 'react';
import Modal from '../../ui/Modal';
import Button from '../../ui/Button';
import { useGame } from '../../../hooks/useGame';
import { getEffectiveRealmSystem } from '../../../services/realmManager';
import { RealmParserService } from '../../../services/RealmParserService';
import { parseRealmString } from '../../../utils/realmParser';
import {
    applyManualCultivationSystemEdit,
    getCultivationEditQuota,
} from '../../../utils/cultivationEditQuotaUtils';
import { AlertTriangle, CheckCircle2, Lock, Plus } from 'lucide-react';

interface CultivationSystemSetupModalProps {
    isOpen: boolean;
    onClose: () => void;
}

export const CultivationSystemSetupModal: React.FC<CultivationSystemSetupModalProps> = ({
    isOpen,
    onClose,
}) => {
    const { knowledgeBase, setKnowledgeBase, setGameMessages, showNotification } = useGame();
    const [majorRealmsRaw, setMajorRealmsRaw] = useState('');
    const [minorRealmsRaw, setMinorRealmsRaw] = useState('');
    const [newMajorToAdd, setNewMajorToAdd] = useState('');
    const [newMinorToAdd, setNewMinorToAdd] = useState('');

    useEffect(() => {
        if (isOpen) {
            const currentSystem = getEffectiveRealmSystem(knowledgeBase);
            setMajorRealmsRaw(
                knowledgeBase.worldConfig?.cultivationSystem?.majorRealmsRaw ||
                    currentSystem.majorRealms.join(' - ')
            );
            setMinorRealmsRaw(
                knowledgeBase.worldConfig?.cultivationSystem?.minorRealmsRaw ||
                    currentSystem.minorRealms.join(' - ')
            );
            setNewMajorToAdd('');
            setNewMinorToAdd('');
        }
    }, [isOpen, knowledgeBase]);

    const quota = useMemo(() => getCultivationEditQuota(knowledgeBase), [knowledgeBase]);

    const parsedPreview = useMemo(() => {
        const majors = RealmParserService.parseMajorRealms(majorRealmsRaw);
        let minors = parseRealmString(minorRealmsRaw);
        if (minors.length === 0) {
            minors = RealmParserService.parseMinorRealms(minorRealmsRaw);
        }
        const lowestRealm =
            majors.length > 0
                ? minors.length > 0
                    ? `${majors[0]} ${minors[0]}`
                    : majors[0]
                : '';
        return { majors, minors, lowestRealm };
    }, [majorRealmsRaw, minorRealmsRaw]);

    const handleAppendMajorRealm = () => {
        const cleaned = newMajorToAdd.trim();
        if (!cleaned) return;
        const existing = RealmParserService.parseMajorRealms(majorRealmsRaw);
        if (existing.some((m) => m.toLowerCase() === cleaned.toLowerCase())) {
            showNotification(`Đại cảnh giới "${cleaned}" đã tồn tại trong danh sách.`, 'warning');
            return;
        }
        setMajorRealmsRaw(existing.length > 0 ? `${existing.join(' - ')} - ${cleaned}` : cleaned);
        setNewMajorToAdd('');
    };

    const handleAppendMinorRealm = () => {
        const cleaned = newMinorToAdd.trim();
        if (!cleaned) return;
        let existing = parseRealmString(minorRealmsRaw);
        if (existing.length === 0) {
            existing = RealmParserService.parseMinorRealms(minorRealmsRaw);
        }
        if (existing.some((m) => m.toLowerCase() === cleaned.toLowerCase())) {
            showNotification(`Tiểu cảnh giới "${cleaned}" đã tồn tại.`, 'warning');
            return;
        }
        setMinorRealmsRaw(existing.length > 0 ? `${existing.join(' - ')} - ${cleaned}` : cleaned);
        setNewMinorToAdd('');
    };

    const handleSave = () => {
        if (quota.availableChances <= 0) {
            showNotification(
                `Bạn chưa đủ cơ hội chỉnh sửa. Còn ${quota.turnsRemainingForNext} lượt nữa sẽ mở khóa lượt tiếp theo.`,
                'warning'
            );
            return;
        }
        if (parsedPreview.majors.length === 0 || parsedPreview.minors.length === 0) {
            showNotification('Đại Cảnh Giới và Tiểu Cảnh Giới không được để trống.', 'error');
            return;
        }

        try {
            const result = applyManualCultivationSystemEdit(
                knowledgeBase,
                majorRealmsRaw,
                minorRealmsRaw
            );

            setKnowledgeBase(result.updatedKb);

            const remainingAfter = Math.max(0, quota.availableChances - 1);
            const summaryMsg =
                `[Hệ thống tu luyện đã được cập nhật] ${result.majorRealms.length} Đại Cảnh Giới × ${result.minorRealms.length} Tiểu Cảnh Giới ` +
                `(${result.majorRealms.join(' → ')}). ` +
                `Đã đồng bộ chỉ số MC${result.mcAdjusted ? ' (cảnh giới MC đã được nắn chuẩn)' : ''} và ${result.adjustedNpcCount} NPC bị ảnh hưởng. ` +
                `Cơ hội chỉnh sửa còn lại: ${remainingAfter}.`;

            setGameMessages((prev) => [
                ...prev,
                {
                    id: `cultivation-edit-${Date.now()}`,
                    type: 'system',
                    content: summaryMsg,
                    timestamp: Date.now(),
                    turnNumber: knowledgeBase.playerStats?.turn || 0,
                },
            ]);

            showNotification('Đã cập nhật hệ thống tu luyện thành công!', 'success');
            onClose();
        } catch (err: any) {
            showNotification(err?.message || 'Không thể cập nhật hệ thống tu luyện.', 'error');
        }
    };

    const canEdit = quota.availableChances > 0;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="⚙️ Thiết Lập Hệ Thống Tu Luyện"
        >
            <div className="space-y-4">
                {/* Thẻ trạng thái hạn mức 100 lượt / cơ hội */}
                <div
                    className={`p-3.5 rounded-xl border ${
                        canEdit
                            ? 'bg-emerald-950/40 border-emerald-500/50'
                            : 'bg-amber-950/35 border-amber-500/40'
                    }`}
                >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2">
                            {canEdit ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                            ) : (
                                <Lock className="w-4 h-4 text-amber-400 shrink-0" />
                            )}
                            <span className="text-xs sm:text-sm font-bold text-gray-100">
                                Quy tắc: Mỗi 100 lượt nhận 1 cơ hội chỉnh sửa / mở rộng
                            </span>
                        </div>
                        <span
                            className={`text-xs font-bold px-2.5 py-0.5 rounded border ${
                                canEdit
                                    ? 'bg-emerald-900/70 text-emerald-200 border-emerald-600/60'
                                    : 'bg-amber-900/60 text-amber-200 border-amber-600/50'
                            }`}
                        >
                            Còn {quota.availableChances} cơ hội
                        </span>
                    </div>

                    <div className="mt-2.5 space-y-1.5 text-[11px] text-gray-300">
                        <div className="flex justify-between">
                            <span>
                                Lượt hiện tại: <strong className="text-sky-300">{quota.currentTurn}</strong> | Đã nhận:{' '}
                                <strong className="text-emerald-300">{quota.earnedChances}</strong> | Đã dùng:{' '}
                                <strong className="text-gray-200">{quota.usedCount}</strong>
                            </span>
                            <span>
                                Mốc kế (lượt {quota.nextMilestoneTurn}): còn{' '}
                                <strong className="text-amber-300">{quota.turnsRemainingForNext} lượt</strong>
                            </span>
                        </div>
                        <div className="w-full h-1.5 bg-gray-800 rounded-full overflow-hidden">
                            <div
                                className={`h-full transition-all duration-300 ${
                                    canEdit ? 'bg-emerald-500' : 'bg-amber-500'
                                }`}
                                style={{ width: `${quota.progressToNextPercent}%` }}
                            />
                        </div>
                    </div>
                </div>

                {!canEdit && (
                    <div className="flex items-start gap-2 p-2.5 rounded-lg bg-slate-900/80 border border-amber-700/40 text-xs text-amber-200">
                        <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                        <span>
                            Bạn đang ở chế độ xem trước. Cần đạt mốc lượt {quota.nextMilestoneTurn} (còn{' '}
                            <strong>{quota.turnsRemainingForNext}</strong> lượt) để nhận thêm 1 cơ hội lưu thay đổi.
                        </span>
                    </div>
                )}

                {/* Chỉnh sửa Đại Cảnh Giới */}
                <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-indigo-300">
                        Đại Cảnh Giới (ngăn cách bởi dấu &quot;-&quot;)
                    </label>
                    <textarea
                        value={majorRealmsRaw}
                        onChange={(e) => setMajorRealmsRaw(e.target.value)}
                        disabled={!canEdit}
                        rows={3}
                        className="w-full p-2.5 bg-gray-900 border border-gray-700 rounded-lg text-xs sm:text-sm text-gray-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                        placeholder="Ví dụ: Luyện Khí - Trúc Cơ - Kim Đan - Nguyên Anh..."
                    />
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={newMajorToAdd}
                            onChange={(e) => setNewMajorToAdd(e.target.value)}
                            disabled={!canEdit}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAppendMajorRealm();
                                }
                            }}
                            placeholder="Nhập tên Đại Cảnh Giới mới để thêm vào cuối..."
                            className="flex-1 px-2.5 py-1.5 bg-gray-900/90 border border-gray-700 rounded text-xs text-gray-100 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                        />
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleAppendMajorRealm}
                            disabled={!canEdit || !newMajorToAdd.trim()}
                            className="shrink-0 text-xs flex items-center gap-1"
                        >
                            <Plus className="w-3.5 h-3.5" /> Thêm Đại Cảnh Giới
                        </Button>
                    </div>
                </div>

                {/* Chỉnh sửa Tiểu Cảnh Giới */}
                <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-indigo-300">
                        Tiểu Cảnh Giới (ngăn cách bởi dấu &quot;-&quot;, hỗ trợ dải số như 1 Tầng - 9 Tầng)
                    </label>
                    <input
                        type="text"
                        value={minorRealmsRaw}
                        onChange={(e) => setMinorRealmsRaw(e.target.value)}
                        disabled={!canEdit}
                        className="w-full p-2.5 bg-gray-900 border border-gray-700 rounded-lg text-xs sm:text-sm text-gray-100 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                        placeholder="Ví dụ: 1 Tầng - 2 Tầng - 3 Tầng... hoặc Sơ Kỳ - Trung Kỳ - Hậu Kỳ"
                    />
                    <div className="flex gap-2">
                        <input
                            type="text"
                            value={newMinorToAdd}
                            onChange={(e) => setNewMinorToAdd(e.target.value)}
                            disabled={!canEdit}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleAppendMinorRealm();
                                }
                            }}
                            placeholder="Nhập tên Tiểu Cảnh Giới mới để thêm vào cuối..."
                            className="flex-1 px-2.5 py-1.5 bg-gray-900/90 border border-gray-700 rounded text-xs text-gray-100 focus:border-emerald-500 focus:outline-none disabled:opacity-60"
                        />
                        <Button
                            variant="outline"
                            size="sm"
                            onClick={handleAppendMinorRealm}
                            disabled={!canEdit || !newMinorToAdd.trim()}
                            className="shrink-0 text-xs flex items-center gap-1"
                        >
                            <Plus className="w-3.5 h-3.5" /> Thêm Tiểu Cảnh Giới
                        </Button>
                    </div>
                </div>

                {/* Xem trước hệ thống */}
                <div className="p-3 rounded-lg bg-slate-900/80 border border-slate-700/70 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-200">
                        <span>
                            Tổng quy mô: <strong>{parsedPreview.majors.length}</strong> Đại ×{' '}
                            <strong>{parsedPreview.minors.length}</strong> Tiểu
                        </span>
                        <span>
                            Cảnh giới khởi đầu:{' '}
                            <strong className="text-emerald-300">
                                {parsedPreview.lowestRealm || 'Chưa hợp lệ'}
                            </strong>
                        </span>
                    </div>
                    {parsedPreview.majors.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-1">
                            {parsedPreview.majors.map((major, idx) => (
                                <span
                                    key={`${major}-${idx}`}
                                    className="text-[11px] px-2 py-0.5 rounded bg-indigo-950/80 border border-indigo-700/50 text-indigo-200"
                                >
                                    {idx + 1}. {major}
                                </span>
                            ))}
                        </div>
                    )}
                    <p className="text-[11px] text-gray-400">
                        * Các nhân vật đang ở cảnh giới hợp lệ sẽ được giữ nguyên; chỉ những cảnh giới không còn trong hệ thống mới được tự động quy đổi và đồng bộ chỉ số.
                    </p>
                </div>

                {/* Nút hành động */}
                <div className="flex justify-end gap-2.5 pt-2 border-t border-gray-700/70">
                    <Button variant="secondary" onClick={onClose}>
                        Đóng
                    </Button>
                    <Button
                        variant="primary"
                        onClick={handleSave}
                        disabled={
                            !canEdit ||
                            parsedPreview.majors.length === 0 ||
                            parsedPreview.minors.length === 0
                        }
                        className="bg-gradient-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 font-semibold"
                    >
                        Lưu &amp; Áp Dụng Hệ Thống Tu Luyện
                    </Button>
                </div>
            </div>
        </Modal>
    );
};
