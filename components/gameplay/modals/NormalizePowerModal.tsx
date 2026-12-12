import React, { useState, useEffect, useMemo } from 'react';
import Modal from '../../ui/Modal';
import Button from '../../ui/Button';
import CultivationAutoFiller from '../../gameSetup/CultivationAutoFiller';
import { StreamingConsole } from '../../gameSetup/StreamingConsole';
import { useGame } from '../../../hooks/useGame';
import { getApiSettings, getCurrentlyUsedApiKeyByCategory } from '../../../services/apiService';
import {
    analyzeNewWorldRealmDraft,
    applyNewWorldRealmSystem,
    buildWorldRealmAnalysisContext,
} from '../../../services/worldRealmMigrationService';
import { RealmParserService } from '../../../services/RealmParserService';
import { parseRealmString } from '../../../utils/realmParser';
import { getModelChainForTask } from '../../../utils/modelFallback';
import { VIETNAMESE } from '../../../constants';

interface NormalizePowerModalProps {
    isOpen: boolean;
    onAgree: () => void;
    onIgnore: () => void;
}

export function NormalizePowerModal({ isOpen, onAgree, onIgnore }: NormalizePowerModalProps) {
    const { knowledgeBase, setKnowledgeBase, setGameMessages, uiState, normalizeNpcRealms, showNotification } = useGame();
    const [isNormalizing, setIsNormalizing] = useState(false);
    const [showRealmSetupEditor, setShowRealmSetupEditor] = useState(false);
    const [isAnalyzingRealm, setIsAnalyzingRealm] = useState(false);
    const [isAutoFillerStreaming, setIsAutoFillerStreaming] = useState(false);
    const [isApplyingRealmSystem, setIsApplyingRealmSystem] = useState(false);
    const [draftMajorRealmsRaw, setDraftMajorRealmsRaw] = useState('');
    const [draftMinorRealmsRaw, setDraftMinorRealmsRaw] = useState('');
    const [migrationProgressText, setMigrationProgressText] = useState<string>('');
    const [migrationStreamPreview, setMigrationStreamPreview] = useState<string>('');
    const [elapsedSeconds, setElapsedSeconds] = useState(0);
    const [usedModelName, setUsedModelName] = useState<string | null>(null);

    const isAnalyzingAny = isAnalyzingRealm || isAutoFillerStreaming;
    const isBusy = isNormalizing || isAnalyzingAny || isApplyingRealmSystem;

    useEffect(() => {
        if (!isOpen) {
            setShowRealmSetupEditor(false);
            setIsAnalyzingRealm(false);
            setIsAutoFillerStreaming(false);
            setIsApplyingRealmSystem(false);
            setDraftMajorRealmsRaw('');
            setDraftMinorRealmsRaw('');
            setMigrationProgressText('');
            setMigrationStreamPreview('');
        }
    }, [isOpen]);

    useEffect(() => {
        let timer: any = null;
        if (isBusy) {
            setElapsedSeconds(0);
            timer = setInterval(() => {
                setElapsedSeconds(prev => prev + 1);
            }, 1000);
        }
        return () => {
            if (timer) clearInterval(timer);
        };
    }, [isBusy]);

    const displacedNames = useMemo(() => {
        const migration = uiState.powerNormalizationsData?.realmMigrationData;
        if (!migration) return [];
        const displacedSet = new Set(migration.displacedNpcIds || []);
        if (displacedSet.size === 0) return [];
        const allNpcs = [
            ...(knowledgeBase.discoveredNPCs || []),
            ...(knowledgeBase.wives || []),
            ...(knowledgeBase.slaves || []),
            ...(knowledgeBase.prisoners || []),
            ...(knowledgeBase.companions || [])
        ];
        const names = new Set<string>();
        allNpcs.forEach((n: any) => {
            if (n?.id && displacedSet.has(n.id) && n.name && !n.isDead) {
                names.add(n.name);
            }
        });
        return Array.from(names);
    }, [uiState.powerNormalizationsData?.realmMigrationData, knowledgeBase]);

    const parsedDraftPreview = useMemo(() => {
        let majors = RealmParserService.parseMajorRealms(draftMajorRealmsRaw);
        if (majors.length === 0) {
            majors = parseRealmString(draftMajorRealmsRaw);
        }
        let minors = parseRealmString(draftMinorRealmsRaw);
        if (minors.length === 0) {
            minors = RealmParserService.parseMinorRealms(draftMinorRealmsRaw);
        }
        const lowestRealm = majors.length > 0 && minors.length > 0
            ? `${majors[0]} ${minors[0]}`
            : (majors[0] || '');
        return { majors, minors, lowestRealm };
    }, [draftMajorRealmsRaw, draftMinorRealmsRaw]);

    if (!isOpen || !uiState.powerNormalizationsData) return null;

    const data = uiState.powerNormalizationsData;
    const { npcsToFixRealm, npcsToFixStats, mcNeedsFix, triggerAction, realmMigrationData, itemsToNormalize = [] } = data;

    const clearPendingMigration = () => {
        if (knowledgeBase.pendingRealmMigration) {
            setKnowledgeBase(prev => prev.pendingRealmMigration ? { ...prev, pendingRealmMigration: undefined } : prev);
        }
    };

    const handleIgnoreOrClose = () => {
        if (isBusy) return;
        clearPendingMigration();
        triggerAction();
        onIgnore();
    };

    const handleAgree = async () => {
        setIsNormalizing(true);
        try {
            if (npcsToFixRealm.length > 0 || itemsToNormalize.length > 0) {
                showNotification(
                    `Đang gọi 1 lượt API chuẩn hóa gộp (${npcsToFixRealm.length} nhân vật & ${itemsToNormalize.length} vật phẩm túi đồ)...`,
                    'info'
                );
            } else {
                showNotification(`Đang chuẩn hóa chỉ số cơ học...`, 'info');
            }

            const res = await (normalizeNpcRealms as (npcs: any[], items?: any[]) => Promise<any>)(npcsToFixRealm, itemsToNormalize);
            if (res?.modelUsed) {
                setUsedModelName(res.modelUsed);
            }
            if (res?.executionTimeMs) {
                setElapsedSeconds(Math.round(res.executionTimeMs / 1000));
            }

            triggerAction(); // Resume action
        } catch (error) {
            console.error("Lỗi chuẩn hóa thực lực:", error);
            showNotification("Đã xảy ra lỗi khi chuẩn hóa thực lực.", "error");
        } finally {
            setIsNormalizing(false);
            onAgree(); // Close modal
        }
    };

    const handleAnalyzeNewWorldRealm = async () => {
        if (!realmMigrationData) return;
        setShowRealmSetupEditor(true);
        setIsAnalyzingRealm(true);
        setMigrationStreamPreview('');
        setMigrationProgressText(`Đang phân tích nguyên tác "${realmMigrationData.toOriginalWork}" để gợi ý hệ thống cảnh giới...`);
        try {
            const res = await analyzeNewWorldRealmDraft({
                kb: knowledgeBase,
                migration: realmMigrationData,
                onProgress: (msg) => setMigrationProgressText(msg),
                onChunk: (txt) => setMigrationStreamPreview(txt)
            });

            if (res.modelUsed) {
                setUsedModelName(res.modelUsed);
            }

            setDraftMajorRealmsRaw(res.majorRealmsRaw);
            setDraftMinorRealmsRaw(res.minorRealmsRaw);
            showNotification(
                `Đã phân tích xong hệ thống cảnh giới cho "${realmMigrationData.toOriginalWork}". Bạn hãy kiểm tra/chỉnh sửa rồi bấm "Thiết Lập & Cập Nhật Hệ Thống".`,
                'info'
            );
        } catch (error: any) {
            console.error("Lỗi khi phân tích hệ thống cảnh giới mới:", error);
            showNotification(`Lỗi khi phân tích hệ thống cảnh giới: ${error?.message || error}`, "error");
        } finally {
            setIsAnalyzingRealm(false);
            setMigrationProgressText('');
        }
    };

    const handleConfirmApplyNewRealmSystem = async () => {
        if (!realmMigrationData) return;
        if (parsedDraftPreview.majors.length === 0 || parsedDraftPreview.minors.length === 0) {
            showNotification(
                'Vui lòng nhập ít nhất 1 Đại Cảnh Giới và 1 Tiểu Cảnh Giới hợp lệ (phân cách bằng dấu " - ").',
                'warning'
            );
            return;
        }

        setIsApplyingRealmSystem(true);
        setMigrationProgressText(`Đang áp đặt hệ thống cảnh giới mới cho "${realmMigrationData.toOriginalWork}" & chuẩn hóa MC/NPC...`);
        try {
            const res = await applyNewWorldRealmSystem({
                kb: knowledgeBase,
                migration: realmMigrationData,
                majorRealmsRaw: draftMajorRealmsRaw,
                minorRealmsRaw: draftMinorRealmsRaw,
                onProgress: (msg) => setMigrationProgressText(msg),
            });

            if (res.modelUsed) {
                setUsedModelName(res.modelUsed);
            }

            setKnowledgeBase(res.updatedKb);

            const displacedLabel = res.displacedNpcNames.length > 0
                ? `cùng ${res.displacedNpcNames.join(', ')}`
                : '(chỉ có MC)';
            const turnNum = res.updatedKb.playerStats?.turn ?? 0;

            setGameMessages(prev => [
                ...prev,
                {
                    id: `sys-realm-migration-${Date.now()}`,
                    type: 'system',
                    content: `⚡ Không thời gian vỡ vụn, sức mạnh chuyển đổi sang nguyên tác "${realmMigrationData.toOriginalWork}"!\n• Hệ thống Đại Cảnh Giới mới: ${res.majorRealmsRaw}\n• MC ${displacedLabel} đã chuyển về cảnh giới thấp nhất: ${res.lowestRealm}\n• Đã chuẩn hóa thực lực cho ${res.normalizedRemainingCount} NPC còn lại theo hệ thống mới.`,
                    timestamp: Date.now(),
                    turnNumber: turnNum
                }
            ]);

            showNotification(
                `Đã thiết lập hệ thống cảnh giới mới cho "${realmMigrationData.toOriginalWork}"! MC & NPC dịch chuyển đã về "${res.lowestRealm}".`,
                'success'
            );

            triggerAction();
            onAgree();
        } catch (error: any) {
            console.error("Lỗi khi áp đặt hệ thống cảnh giới & chuẩn hóa:", error);
            showNotification(`Lỗi thiết lập hệ thống cảnh giới: ${error?.message || error}`, "error");
        } finally {
            setIsApplyingRealmSystem(false);
            setMigrationProgressText('');
        }
    };

    const totalIssues = npcsToFixRealm.length + npcsToFixStats.length + (mcNeedsFix ? 1 : 0) + itemsToNormalize.length;
    const apiSettings = getApiSettings();
    const sourceLabel = apiSettings.apiKeySource === 'system' ? "KEY HỆ THỐNG" : (apiSettings.apiKeySource === 'user' ? "KEY CÁ NHÂN" : "PROXY API");
    let keyOrderBadge = sourceLabel;
    const activeCategory = isAnalyzingAny ? 'main' : (isApplyingRealmSystem ? 'combat' : 'combat');
    if (apiSettings.apiKeySource === 'user') {
        const activeKey = getCurrentlyUsedApiKeyByCategory(activeCategory) || '';
        const keys = (apiSettings.userApiKeys || []).filter(k => k && k.trim() !== '');
        const idx = keys.indexOf(activeKey);
        if (idx !== -1) keyOrderBadge = `KEY CÁ NHÂN #${idx + 1}`;
    }
    const dynamicModel = isAnalyzingAny
        ? (getModelChainForTask('main', apiSettings)[0] || 'main')
        : (getModelChainForTask('combat', apiSettings)[0] || 'combat');
    const displayModel = (usedModelName || dynamicModel).toUpperCase();
    const activePurpose = isAnalyzingAny
        ? 'Phân tích nguyên tác & gợi ý hệ thống cảnh giới mới'
        : isApplyingRealmSystem
            ? 'Áp đặt hệ thống cảnh giới mới & chuẩn hóa MC/NPC'
            : (isNormalizing
                ? (itemsToNormalize.length > 0
                    ? 'Chuẩn hóa thực lực nhân vật & gán kỹ năng chiến đấu vật phẩm'
                    : 'Chuẩn hóa thực lực nhân vật')
                : (itemsToNormalize.length > 0
                    ? 'Sẵn sàng chuẩn hóa thực lực & gán kỹ năng vật phẩm túi đồ'
                    : 'Sẵn sàng kiểm tra / chuyển đổi'));

    const worldAnalysisContext = realmMigrationData
        ? buildWorldRealmAnalysisContext(knowledgeBase, realmMigrationData)
        : '';

    return (
        <Modal isOpen={isOpen} onClose={handleIgnoreOrClose} title="⚠️ Chuẩn Hóa Thực Lực (Nhân Vật & Vật Phẩm)">
            <div className="space-y-4">
                {realmMigrationData && (
                    <div className="p-3.5 rounded-xl bg-gradient-to-br from-purple-950/75 via-indigo-950/80 to-slate-950 border border-purple-400/60 shadow-[0_0_20px_rgba(168,85,247,0.25)] space-y-2.5">
                        <div className="flex items-center gap-2 text-amber-300 font-extrabold text-sm tracking-wide">
                            <span className="animate-pulse">⚡</span>
                            <span>Không thời gian vỡ vụn, sức mạnh chuyển đổi</span>
                        </div>
                        <p className="text-xs text-indigo-100 leading-relaxed">
                            Thế giới vừa dịch chuyển từ <strong className="text-amber-300">"{realmMigrationData.fromOriginalWork}"</strong> sang{' '}
                            <strong className="text-emerald-300">"{realmMigrationData.toOriginalWork}"</strong>. Bạn có muốn theo hệ thống sức mạnh của thế giới mới không?
                        </p>
                        <div className="text-[11px] bg-black/35 border border-purple-500/30 rounded-lg p-2.5 space-y-1 text-gray-200">
                            <div>
                                • <strong className="text-cyan-300">MC &amp; NPC bị dịch chuyển</strong>{' '}
                                ({displacedNames.length > 0 ? displacedNames.join(', ') : 'Chỉ có MC'}):{' '}
                                <span className="text-emerald-300">Sẽ đổi về cảnh giới thấp nhất của hệ thống mới.</span>
                            </div>
                            <div>
                                • <strong className="text-amber-200">Các NPC còn lại</strong>:{' '}
                                <span className="text-gray-300">Đồng thời tiến hành chuẩn hóa thực lực như bình thường theo hệ thống mới.</span>
                            </div>
                        </div>

                        {!showRealmSetupEditor && (
                            <Button
                                variant="primary"
                                onClick={handleAnalyzeNewWorldRealm}
                                disabled={isBusy}
                                className="w-full bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 border border-purple-300/40 font-bold text-xs py-2.5 shadow-lg"
                            >
                                🔮 Phân tích &amp; thiết lập cảnh giới sức mạnh thế giới mới
                            </Button>
                        )}

                        {showRealmSetupEditor && (
                            <div className="mt-2 p-3.5 bg-slate-900/85 border border-indigo-500/40 rounded-lg space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <h4 className="text-xs sm:text-sm font-bold text-indigo-300 uppercase tracking-wider">
                                        Thiết Lập Hệ Thống Tu Luyện ({realmMigrationData.toOriginalWork})
                                    </h4>
                                </div>

                                <CultivationAutoFiller
                                    worldContext={worldAnalysisContext}
                                    targetOriginalWork={realmMigrationData.toOriginalWork}
                                    npcs={[]}
                                    onGenerated={(major, minor) => {
                                        setDraftMajorRealmsRaw(major);
                                        setDraftMinorRealmsRaw(minor);
                                        showNotification(
                                            'Đã cập nhật kết quả phân tích từ AI. Bạn có thể chỉnh sửa trước khi bấm Thiết Lập.',
                                            'info'
                                        );
                                    }}
                                    onNestedChange={() => {}}
                                    batchUpdateNPCs={() => {}}
                                    setStreamingText={setMigrationStreamPreview}
                                    setIsStreamingActive={setIsAutoFillerStreaming}
                                />

                                {(isAnalyzingAny || migrationStreamPreview) && (
                                    <StreamingConsole
                                        streamingText={migrationStreamPreview}
                                        isStreamingActive={isAnalyzingAny}
                                        onClose={() => setMigrationStreamPreview('')}
                                    />
                                )}

                                <div className="space-y-1.5">
                                    <label className="block text-xs font-medium text-gray-300">
                                        Đại Cảnh Giới (VD: Luyện Khí - Trúc Cơ - Kim Đan)
                                    </label>
                                    <textarea
                                        value={draftMajorRealmsRaw}
                                        onChange={(e) => setDraftMajorRealmsRaw(e.target.value)}
                                        disabled={isBusy}
                                        className="w-full p-2 bg-gray-800 border border-gray-700 rounded text-xs sm:text-sm text-gray-100 focus:border-indigo-500 focus:outline-none"
                                        rows={2}
                                        placeholder={isAnalyzingAny ? "AI đang phân tích Đại Cảnh Giới..." : "Cảnh giới 1 - Cảnh giới 2 - Cảnh giới 3..."}
                                    />
                                </div>

                                <div className="space-y-1.5">
                                    <label className="block text-xs font-medium text-gray-300">
                                        Tiểu Cảnh Giới (VD: Tầng 1 - Tầng 2 - ... hoặc Sơ Kỳ - Trung Kỳ - Hậu Kỳ)
                                    </label>
                                    <input
                                        type="text"
                                        value={draftMinorRealmsRaw}
                                        onChange={(e) => setDraftMinorRealmsRaw(e.target.value)}
                                        disabled={isBusy}
                                        className="w-full p-2 bg-gray-800 border border-gray-700 rounded text-xs sm:text-sm text-gray-100 focus:border-indigo-500 focus:outline-none"
                                        placeholder={isAnalyzingAny ? "AI đang phân tích Tiểu Cảnh Giới..." : "Tầng 1 - Tầng 2 - ... hoặc Sơ Kỳ - Trung Kỳ - Hậu Kỳ"}
                                    />
                                </div>

                                <div className="text-[11px] bg-indigo-950/50 border border-indigo-500/30 rounded px-2.5 py-2 text-indigo-200 flex flex-wrap items-center justify-between gap-1">
                                    <span>
                                        Hệ thống dự kiến: <strong>{parsedDraftPreview.majors.length}</strong> Đại × <strong>{parsedDraftPreview.minors.length}</strong> Tiểu
                                    </span>
                                    <span>
                                        Cảnh giới thấp nhất (MC &amp; NPC dịch chuyển):{' '}
                                        <strong className="text-emerald-300">
                                            {parsedDraftPreview.lowestRealm || 'Chưa hợp lệ'}
                                        </strong>
                                    </span>
                                </div>

                                {migrationProgressText && (
                                    <div className="text-[11px] text-purple-200 bg-purple-900/40 border border-purple-500/40 rounded-lg px-3 py-2 font-mono">
                                        {migrationProgressText}
                                    </div>
                                )}

                                <Button
                                    onClick={handleConfirmApplyNewRealmSystem}
                                    disabled={isBusy || parsedDraftPreview.majors.length === 0 || parsedDraftPreview.minors.length === 0}
                                    variant="primary"
                                    className="w-full bg-gradient-to-r from-emerald-600 to-indigo-600 hover:from-emerald-500 hover:to-indigo-500 font-bold text-xs py-2.5"
                                    size="sm"
                                >
                                    {isApplyingRealmSystem
                                        ? "Đang áp đặt hệ thống mới & chuẩn hóa MC/NPC..."
                                        : "Thiết Lập & Cập Nhật Hệ Thống"}
                                </Button>
                            </div>
                        )}
                    </div>
                )}

                {totalIssues > 0 ? (
                    <p className="text-gray-300">
                        Phát hiện <span className="font-bold text-red-400">{totalIssues}</span> trường hợp sai lệch cảnh giới hoặc chỉ số so với quy chuẩn của trò chơi.
                    </p>
                ) : (
                    <p className="text-gray-300 text-sm">
                        Chưa phát hiện sai lệch chỉ số trên hệ thống cũ. Hãy chọn thiết lập cảnh giới thế giới mới ở trên hoặc giữ nguyên hệ thống hiện tại để tiếp tục.
                    </p>
                )}

                {totalIssues > 0 && (
                <div className="max-h-60 overflow-y-auto space-y-2 bg-slate-900/60 p-3 rounded-lg border border-slate-700/50 text-sm">
                    {mcNeedsFix && (
                        <div className="p-2.5 rounded bg-blue-950/40 border border-blue-800/60">
                            <div className="font-semibold text-blue-300 flex items-center justify-between">
                                <span>Nhân vật chính (Bạn)</span>
                                <span className="text-xs bg-blue-900/60 text-blue-200 px-2 py-0.5 rounded font-normal">{knowledgeBase.playerStats.realm || "Phàm Nhân"}</span>
                            </div>
                            <div className="text-xs text-gray-300 mt-1.5">
                                Chỉ số sai lệch: <span className="font-medium text-red-400">{(data.mcDeviantStats || ["Sinh Lực / Sức Tấn Công / Linh Lực"]).join(", ")}</span> (vượt ngưỡng 95%-105% chuẩn cảnh giới)
                            </div>
                        </div>
                    )}

                    {data.realmIssuesDetails && data.realmIssuesDetails.length > 0 ? (
                        data.realmIssuesDetails.map((item, idx) => (
                            <div key={`realm-${idx}`} className="p-2.5 rounded bg-yellow-950/40 border border-yellow-800/60">
                                <div className="font-semibold text-yellow-300 flex items-center justify-between">
                                    <span>{item.name}</span>
                                    <span className="text-xs bg-yellow-900/60 text-yellow-200 px-2 py-0.5 rounded font-normal">{item.realm}</span>
                                </div>
                                <div className="text-xs text-gray-300 mt-1.5">
                                    Lỗi: <span className="font-medium text-yellow-400">Cảnh giới không thuộc hệ thống tu luyện hiện hành</span>
                                </div>
                            </div>
                        ))
                    ) : (
                        npcsToFixRealm.length > 0 && npcsToFixRealm.map((npc, idx) => (
                            <div key={`realm-fallback-${idx}`} className="p-2.5 rounded bg-yellow-950/40 border border-yellow-800/60">
                                <div className="font-semibold text-yellow-300 flex items-center justify-between">
                                    <span>{npc.name || "Không rõ"}</span>
                                    <span className="text-xs bg-yellow-900/60 text-yellow-200 px-2 py-0.5 rounded font-normal">{npc.realm || "Phàm Nhân"}</span>
                                </div>
                                <div className="text-xs text-gray-300 mt-1.5">
                                    Lỗi: <span className="font-medium text-yellow-400">Cảnh giới không thuộc hệ thống tu luyện hiện hành</span>
                                </div>
                            </div>
                        ))
                    )}

                    {data.statsIssuesDetails && data.statsIssuesDetails.length > 0 ? (
                        data.statsIssuesDetails.map((item, idx) => (
                            <div key={`stats-${idx}`} className="p-2.5 rounded bg-orange-950/40 border border-orange-800/60">
                                <div className="font-semibold text-orange-300 flex items-center justify-between">
                                    <span>{item.name}</span>
                                    <span className="text-xs bg-orange-900/60 text-orange-200 px-2 py-0.5 rounded font-normal">{item.realm}</span>
                                </div>
                                <div className="text-xs text-gray-300 mt-1.5">
                                    Chỉ số sai lệch: <span className="font-medium text-red-400">{item.deviantStats.join(", ")}</span> (không khớp chuẩn 95%-105% cảnh giới)
                                </div>
                            </div>
                        ))
                    ) : (
                        npcsToFixStats.length > 0 && npcsToFixStats.map((npc, idx) => (
                            <div key={`stats-fallback-${idx}`} className="p-2.5 rounded bg-orange-950/40 border border-orange-800/60">
                                <div className="font-semibold text-orange-300 flex items-center justify-between">
                                    <span>{npc.name || "Không rõ"}</span>
                                    <span className="text-xs bg-orange-900/60 text-orange-200 px-2 py-0.5 rounded font-normal">{npc.realm || "Phàm Nhân"}</span>
                                </div>
                                <div className="text-xs text-gray-300 mt-1.5">
                                    Chỉ số sai lệch: <span className="font-medium text-red-400">Sinh Lực / Sức Tấn Công / Linh Lực</span> (không khớp chuẩn 95%-105% cảnh giới)
                                </div>
                            </div>
                        ))
                    )}

                    {itemsToNormalize.length > 0 && itemsToNormalize.map((item, idx) => (
                        <div key={`item-${item.id || idx}`} className="p-2.5 rounded bg-emerald-950/40 border border-emerald-700/60">
                            <div className="font-semibold text-emerald-300 flex items-center justify-between gap-2">
                                <span className="truncate">{item.name} {item.quantity > 1 ? `(x${item.quantity})` : ''}</span>
                                <span className="text-xs bg-emerald-900/60 text-emerald-200 px-2 py-0.5 rounded font-normal shrink-0">
                                    Vật phẩm: {item.itemRealm || knowledgeBase.playerStats.realm || "Phàm Nhân"}
                                </span>
                            </div>
                            <div className="text-xs text-gray-300 mt-1.5">
                                Loại: <span className="text-emerald-200">{VIETNAMESE[`itemCategory_${item.category}` as keyof typeof VIETNAMESE] || item.category}</span> | Trạng thái: <span className="font-medium text-amber-300">Chưa gán kỹ năng chiến đấu</span>
                            </div>
                        </div>
                    ))}
                </div>
                )}

                {totalIssues > 0 && (
                <div className="bg-blue-900/30 p-3 rounded border border-blue-800 text-sm text-blue-200">
                    <p className="font-semibold mb-1">Bạn có muốn tự động chuẩn hóa?</p>
                    <p>Hệ thống sẽ gọi API để quy đổi cảnh giới sai, điều chỉnh cơ học chỉ số HP/ATK về 95%-105% chuẩn cảnh giới, đồng thời đánh giá vật phẩm túi đồ để gán kỹ năng chiến đấu quy đổi theo cảnh giới vật phẩm.</p>
                    <p className="mt-2 text-yellow-300 text-xs italic">
                        *Lưu ý: Quá trình này có gọi API. Vui lòng đợi thêm 15 giây sau khi hoàn tất để tránh quá tải RPM của Google Gemini.
                    </p>
                </div>
                )}

                {/* Model & Execution Time Badge */}
                <div className="flex flex-col items-center gap-1 my-2">
                    <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-900/90 border border-indigo-500/40 shadow-lg shadow-indigo-950/50 backdrop-blur-md">
                        {isBusy ? (
                            <div className="w-2.5 h-2.5 border-2 border-indigo-400 border-t-transparent rounded-full animate-spin shrink-0" />
                        ) : (
                            <div className="w-2 h-2 rounded-full bg-indigo-400 animate-pulse shrink-0" />
                        )}
                        <span className="text-xs font-mono font-semibold uppercase tracking-wider text-indigo-100">
                            {keyOrderBadge}: {displayModel}
                        </span>
                        <span className="bg-indigo-950/80 text-indigo-300 border border-indigo-700/50 px-2 py-0.5 rounded-full font-mono text-xs font-bold shrink-0">
                            {elapsedSeconds}S
                        </span>
                    </div>
                    <span className="text-[10px] text-gray-400 font-mono">
                        Mục đích: {activePurpose}
                    </span>
                </div>
                
                <div className="flex flex-wrap gap-3 justify-end mt-6">
                    <Button variant="secondary" onClick={handleIgnoreOrClose} disabled={isBusy}>
                        Không, cứ tiếp tục
                    </Button>
                    {totalIssues > 0 && (
                        <Button variant="primary" onClick={handleAgree} disabled={isBusy}>
                            {isNormalizing ? "Đang chuẩn hóa..." : "Đồng ý (Chuẩn hóa)"}
                        </Button>
                    )}
                </div>
            </div>
        </Modal>
    );
}
