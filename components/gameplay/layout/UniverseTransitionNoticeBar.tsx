import React from 'react';
import { PendingUniverseTransition } from '../../../types';

interface UniverseTransitionNoticeBarProps {
    transition?: PendingUniverseTransition;
    isGeneratingTimeline?: boolean;
    generatingWorkName?: string | null;
    progressText?: string;
    elapsedSeconds?: number;
    modelLabel?: string | null;
    apiKeyLabel?: string | null;
    onOpenTimelineModal?: () => void;
}

export const UniverseTransitionNoticeBar: React.FC<UniverseTransitionNoticeBarProps> = ({
    transition,
    isGeneratingTimeline = false,
    generatingWorkName,
    progressText,
    elapsedSeconds = 0,
    modelLabel,
    apiKeyLabel,
    onOpenTimelineModal
}) => {
    if (!isGeneratingTimeline && !transition) return null;

    return (
        <div className="mx-3 sm:mx-4 mb-2 space-y-1.5">
            {isGeneratingTimeline && (
                <div className="px-3.5 py-2.5 rounded-xl bg-indigo-950/90 border border-indigo-400/60 shadow-[0_0_16px_rgba(99,102,241,0.3)] flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-100">
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <span className="relative flex h-2.5 w-2.5 shrink-0">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-indigo-400"></span>
                        </span>
                        <div className="min-w-0 flex-1">
                            <div className="font-bold text-indigo-200 truncate">
                                Đang tạo 10 sự kiện đầu{generatingWorkName ? `: "${generatingWorkName}"` : ''}
                            </div>
                            <div className="text-[11px] text-gray-300 truncate">
                                {progressText || 'Đang khởi tạo dòng thời gian nguyên tác ở chế độ nền...'}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 font-mono text-[10px]">
                        {apiKeyLabel && (
                            <span className="px-2 py-0.5 rounded bg-gray-900/90 border border-gray-700 text-amber-300">
                                {apiKeyLabel}
                            </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-indigo-900/80 border border-indigo-500/40 text-indigo-200 max-w-[150px] truncate">
                            {modelLabel || 'economy'}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-300 font-bold">
                            {elapsedSeconds}s
                        </span>
                        {onOpenTimelineModal && (
                            <button
                                type="button"
                                onClick={onOpenTimelineModal}
                                className="ml-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-sans font-bold text-[11px] border border-indigo-400/60 transition cursor-pointer"
                            >
                                Mở lại Modal
                            </button>
                        )}
                    </div>
                </div>
            )}

            {!isGeneratingTimeline && transition && (
                <div className="px-3.5 py-2 rounded-lg bg-indigo-950/85 border border-indigo-400/60 shadow-[0_0_12px_rgba(99,102,241,0.25)] flex items-center justify-between gap-2 text-xs text-indigo-100">
                    <div className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0 font-black text-indigo-300 uppercase tracking-wider">
                            ✨ Chờ chuyển vũ trụ
                        </span>
                        <span className="truncate text-gray-200">
                            Lần bấm Gửi tiếp theo sẽ <strong className="text-white">đè lên mọi hành động nhập</strong> để Odin &amp; Rastarock chỉ kể cảnh chuyển từ{' '}
                            <strong className="text-amber-300">{transition.fromOriginalWork}</strong> sang{' '}
                            <strong className="text-emerald-300">{transition.toOriginalWork}</strong> (1 lần duy nhất).
                        </span>
                    </div>
                    {onOpenTimelineModal && (
                        <button
                            type="button"
                            onClick={onOpenTimelineModal}
                            className="shrink-0 px-2.5 py-1 rounded-md bg-indigo-800/80 hover:bg-indigo-700 text-indigo-100 font-semibold text-[11px] border border-indigo-400/40 transition cursor-pointer"
                        >
                            Xem 10 sự kiện
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};
