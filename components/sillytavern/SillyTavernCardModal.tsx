import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
    SavedSillyTavernCard,
    SillyTavernCardData,
    SillyTavernCardRole,
    WorldSettings,
} from '../../types';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import {
    buildWorldSettingsFromSillyTavernCard,
    getSillyTavernApiDisclosure,
    isCardLikelyEnglish,
    parseSillyTavernCardFile,
    replaceSillyTavernMacros,
    SillyTavernCultivationConfig,
    translateSillyTavernCardToVietnamese,
} from '../../services/sillyTavernCardService';
import SillyTavernCultivationSetupPanel, {
    createInitialSillyTavernCultivationConfig,
} from './SillyTavernCultivationSetupPanel';
import {
    deleteSillyTavernCardFromIndexedDB,
    loadSillyTavernCardsFromIndexedDB,
    saveSillyTavernCardToIndexedDB,
} from '../../services/indexedDBService';
import {
    BookOpen,
    Check,
    Globe,
    ImagePlus,
    Languages,
    Library,
    Loader2,
    Play,
    Search,
    SlidersHorizontal,
    Trash2,
    Upload,
    User,
    Users,
} from 'lucide-react';

interface SillyTavernCardModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialCard?: SillyTavernCardData | null;
    initialFile?: File | null;
    initialTab?: 'import' | 'library';
    baseSettings?: WorldSettings;
    onApplyToSetup: (result: { worldSettings: WorldSettings; playerAvatarData: string | null }) => void;
    onPlayImmediately?: (worldSettings: WorldSettings, playerAvatarData: string | null) => void;
    notify?: (message: string, type: 'success' | 'error' | 'info' | 'warning') => void;
}

const CardPortrait: React.FC<{
    src?: string;
    name: string;
    className?: string;
}> = ({ src, name, className = '' }) => {
    const [imgError, setImgError] = useState(false);

    useEffect(() => {
        setImgError(false);
    }, [src]);

    const initial = (name || '?').trim().charAt(0).toUpperCase() || '?';

    if (src && !imgError) {
        return (
            <img
                src={src}
                alt={name}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className={`w-full h-full object-cover ${className}`}
            />
        );
    }

    return (
        <div
            className={`w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 via-indigo-950 to-slate-900 text-indigo-200 select-none ${className}`}
        >
            <span className="text-4xl font-bold tracking-tight">{initial}</span>
            <span className="mt-1 text-[11px] text-slate-400 px-2 text-center truncate max-w-full">
                Không có ảnh PNG
            </span>
        </div>
    );
};

const SillyTavernCardModal: React.FC<SillyTavernCardModalProps> = ({
    isOpen,
    onClose,
    initialCard = null,
    initialFile = null,
    initialTab = 'import',
    baseSettings,
    onApplyToSetup,
    onPlayImmediately,
    notify,
}) => {
    const [activeTab, setActiveTab] = useState<'import' | 'library'>(initialTab);
    const [rawCard, setRawCard] = useState<SillyTavernCardData | null>(null);
    const [translatedCard, setTranslatedCard] = useState<SillyTavernCardData | null>(null);
    const [viewingTranslated, setViewingTranslated] = useState<boolean>(true);
    const [activeLibraryId, setActiveLibraryId] = useState<string | null>(null);

    const [role, setRole] = useState<SillyTavernCardRole>('npc');
    const [mcNameOverride, setMcNameOverride] = useState<string>('Lữ Khách');
    const [mcGenderOverride, setMcGenderOverride] = useState<'Nam' | 'Nữ' | 'Khác'>('Nam');

    const [selectedGreetingIndex, setSelectedGreetingIndex] = useState<number>(0);
    const [includeLorebook, setIncludeLorebook] = useState<boolean>(true);
    const [useFirstMessageAsOpening, setUseFirstMessageAsOpening] = useState<boolean>(true);
    const [nsfwMode, setNsfwMode] = useState<boolean>(false);
    const [enableCultivation, setEnableCultivation] = useState<boolean>(false);
    const [cultivationConfig, setCultivationConfig] = useState<SillyTavernCultivationConfig>(() =>
        createInitialSillyTavernCultivationConfig(baseSettings)
    );
    const [saveToLibrary, setSaveToLibrary] = useState<boolean>(true);
    const [shouldAutoTranslate, setShouldAutoTranslate] = useState<boolean>(false);

    const [isDragging, setIsDragging] = useState(false);
    const [isParsingFile, setIsParsingFile] = useState(false);
    const [isTranslating, setIsTranslating] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [parseError, setParseError] = useState<string | null>(null);

    // Thông tin API minh bạch theo chuẩn hệ thống
    const [apiStatus, setApiStatus] = useState<{
        sourceLabel: string;
        keyOrderLabel: string;
        modelLabel: string;
        elapsedSeconds: number;
        purpose: string;
        state: 'running' | 'done' | 'error';
        detail?: string;
    } | null>(null);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    // Thư viện Card
    const [libraryCards, setLibraryCards] = useState<SavedSillyTavernCard[]>([]);
    const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
    const [librarySearch, setLibrarySearch] = useState('');
    const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

    const fileInputRef = useRef<HTMLInputElement>(null);

    const stopTimer = useCallback(() => {
        if (timerRef.current) {
            clearInterval(timerRef.current);
            timerRef.current = null;
        }
    }, []);

    useEffect(() => {
        return () => stopTimer();
    }, [stopTimer]);

    const refreshLibrary = useCallback(async () => {
        setIsLoadingLibrary(true);
        try {
            const items = await loadSillyTavernCardsFromIndexedDB();
            setLibraryCards(items);
        } catch (err) {
            console.error('Lỗi tải thư viện Card SillyTavern:', err);
        } finally {
            setIsLoadingLibrary(false);
        }
    }, []);

    const applyParsedCardToState = useCallback(
        (card: SillyTavernCardData, existingTranslated?: SillyTavernCardData, libraryId?: string, defaultRole?: SillyTavernCardRole) => {
            setRawCard(card);
            setTranslatedCard(existingTranslated || null);
            setViewingTranslated(Boolean(existingTranslated));
            setActiveLibraryId(libraryId || null);
            setSelectedGreetingIndex(0);
            setParseError(null);
            setApiStatus(null);

            const englishDetected = isCardLikelyEnglish(card);
            setShouldAutoTranslate(!existingTranslated && englishDetected);

            const initialRole: SillyTavernCardRole = defaultRole || (card.firstMes ? 'npc' : 'mc');
            setRole(initialRole);

            const resolvedCard = existingTranslated || card;
            if (initialRole === 'mc') {
                setMcNameOverride(resolvedCard.name || 'Nhân vật chính');
                setMcGenderOverride(resolvedCard.inferredGender || baseSettings?.playerGender || 'Nữ');
            } else {
                setMcNameOverride(
                    baseSettings?.playerName && baseSettings.playerName !== 'Người chơi'
                        ? baseSettings.playerName
                        : 'Lữ Khách'
                );
                if (baseSettings?.playerGender) {
                    setMcGenderOverride(baseSettings.playerGender);
                }
            }
            if (typeof baseSettings?.nsfwMode === 'boolean') {
                setNsfwMode(baseSettings.nsfwMode);
            }
            setCultivationConfig(createInitialSillyTavernCultivationConfig(baseSettings));

            setActiveTab('import');
        },
        [baseSettings]
    );

    const handleFileProcess = useCallback(
        async (file: File) => {
            setIsParsingFile(true);
            setParseError(null);
            try {
                const parsed = await parseSillyTavernCardFile(file);
                applyParsedCardToState(parsed);
                notify?.(`Đã đọc thành công Card "${parsed.name}" (${parsed.specVersion.toUpperCase()}).`, 'success');
            } catch (err) {
                const msg = err instanceof Error ? err.message : String(err);
                setParseError(msg);
                notify?.(msg, 'error');
            } finally {
                setIsParsingFile(false);
            }
        },
        [applyParsedCardToState, notify]
    );

    useEffect(() => {
        if (!isOpen) return;
        refreshLibrary();
        setActiveTab(initialTab);
        setConfirmDeleteId(null);

        if (initialFile) {
            handleFileProcess(initialFile);
        } else if (initialCard) {
            applyParsedCardToState(initialCard);
        }
    }, [isOpen, initialTab, initialFile, initialCard, refreshLibrary, handleFileProcess, applyParsedCardToState]);

    const displayCard: SillyTavernCardData | null = useMemo(() => {
        if (!rawCard) return null;
        if (viewingTranslated && translatedCard) return translatedCard;
        return rawCard;
    }, [rawCard, translatedCard, viewingTranslated]);

    const effectiveMcName = useMemo(() => {
        if (!displayCard) return mcNameOverride;
        return role === 'mc'
            ? (mcNameOverride.trim() || displayCard.name)
            : (mcNameOverride.trim() || 'Lữ Khách');
    }, [displayCard, role, mcNameOverride]);

    const allGreetings = useMemo(() => {
        if (!displayCard) return [];
        return [displayCard.firstMes, ...(displayCard.alternateGreetings || [])].filter(Boolean);
    }, [displayCard]);

    const currentGreetingPreview = useMemo(() => {
        if (!displayCard || allGreetings.length === 0) return '';
        const chosen = allGreetings[selectedGreetingIndex] || allGreetings[0] || '';
        return replaceSillyTavernMacros(chosen, displayCard.name, effectiveMcName);
    }, [displayCard, allGreetings, selectedGreetingIndex, effectiveMcName]);

    const loreEntriesCount = useMemo(() => {
        return (displayCard?.characterBook?.entries || []).filter((e) => e.enabled).length;
    }, [displayCard]);

    const cultivationWorldContext = useMemo(() => {
        if (!displayCard) return '';
        const loreSnippet = (displayCard.characterBook?.entries || [])
            .filter((e) => e.enabled)
            .slice(0, 15)
            .map((e) => {
                const title = e.comment || e.name || e.keys.slice(0, 3).join(', ');
                return `${title ? `[${title}] ` : ''}${e.content.slice(0, 350)}`;
            })
            .join('\n');
        return [
            displayCard.inferredTheme ? `Chủ đề: ${displayCard.inferredTheme}` : '',
            displayCard.scenario ? `Bối cảnh: ${displayCard.scenario}` : '',
            displayCard.description ? `Mô tả nhân vật/thế giới: ${displayCard.description.slice(0, 1500)}` : '',
            displayCard.systemPrompt ? `Chỉ dẫn hệ thống: ${displayCard.systemPrompt.slice(0, 800)}` : '',
            loreSnippet ? `Tri thức Lorebook:\n${loreSnippet}` : '',
        ]
            .filter(Boolean)
            .join('\n\n')
            .trim();
    }, [displayCard]);

    const handleTranslateNow = async (): Promise<SillyTavernCardData | null> => {
        if (!rawCard) return null;
        setIsTranslating(true);
        setParseError(null);

        const disclosure = getSillyTavernApiDisclosure('economy');
        const purpose = `Dịch & bản địa hóa Card SillyTavern "${rawCard.name}" sang tiếng Việt`;
        const startedAt = Date.now();

        setApiStatus({
            sourceLabel: disclosure.sourceLabel,
            keyOrderLabel: disclosure.keyOrderLabel,
            modelLabel: disclosure.modelLabel,
            elapsedSeconds: 0,
            purpose,
            state: 'running',
        });

        stopTimer();
        timerRef.current = setInterval(() => {
            setApiStatus((prev) =>
                prev ? { ...prev, elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000) } : prev
            );
        }, 1000);

        try {
            const { translatedCard: translated, modelUsed, elapsedSeconds } =
                await translateSillyTavernCardToVietnamese(rawCard);

            stopTimer();
            setTranslatedCard(translated);
            setViewingTranslated(true);
            setShouldAutoTranslate(false);

            setApiStatus({
                sourceLabel: disclosure.sourceLabel,
                keyOrderLabel: disclosure.keyOrderLabel,
                modelLabel: modelUsed || disclosure.modelLabel,
                elapsedSeconds,
                purpose,
                state: 'done',
                detail: `Đã dịch xong (${translated.inferredGenre || 'Tự định nghĩa'}).`,
            });

            if (activeLibraryId) {
                const existing = libraryCards.find((c) => c.id === activeLibraryId);
                await saveSillyTavernCardToIndexedDB({
                    id: activeLibraryId,
                    name: translated.name || rawCard.name,
                    avatarDataUrl: rawCard.avatarDataUrl,
                    rawCard,
                    translatedCard: translated,
                    defaultRole: role,
                    isTranslated: true,
                    createdAt: existing?.createdAt || Date.now(),
                    updatedAt: Date.now(),
                });
                await refreshLibrary();
            }

            notify?.(`Đã dịch Card "${translated.name}" sang tiếng Việt.`, 'success');
            return translated;
        } catch (err) {
            stopTimer();
            const msg = err instanceof Error ? err.message : String(err);
            setApiStatus((prev) =>
                prev
                    ? {
                          ...prev,
                          elapsedSeconds: Number(((Date.now() - startedAt) / 1000).toFixed(1)),
                          state: 'error',
                          detail: msg,
                      }
                    : null
            );
            setParseError(`Lỗi dịch AI: ${msg}`);
            notify?.(`Lỗi dịch Card: ${msg}`, 'error');
            return null;
        } finally {
            setIsTranslating(false);
        }
    };

    const handleFinalize = async (mode: 'setup' | 'play') => {
        if (!rawCard) return;
        setIsSubmitting(true);
        try {
            let finalCard: SillyTavernCardData =
                viewingTranslated && translatedCard ? translatedCard : rawCard;

            if (shouldAutoTranslate && !translatedCard) {
                const translated = await handleTranslateNow();
                if (translated) {
                    finalCard = translated;
                }
            }

            let savedId = activeLibraryId || undefined;
            if (saveToLibrary) {
                savedId =
                    savedId ||
                    `st-card-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
                const existing = libraryCards.find((c) => c.id === savedId);
                await saveSillyTavernCardToIndexedDB({
                    id: savedId,
                    name: finalCard.name || rawCard.name,
                    avatarDataUrl: rawCard.avatarDataUrl,
                    rawCard,
                    translatedCard: translatedCard || (finalCard !== rawCard ? finalCard : undefined),
                    defaultRole: role,
                    isTranslated: Boolean(translatedCard || finalCard !== rawCard),
                    createdAt: existing?.createdAt || Date.now(),
                    updatedAt: Date.now(),
                });
                setActiveLibraryId(savedId);
                await refreshLibrary();
            }

            const { worldSettings, playerAvatarData } = buildWorldSettingsFromSillyTavernCard(
                finalCard,
                {
                    role,
                    cardId: savedId,
                    selectedGreetingIndex,
                    includeLorebook,
                    useFirstMessageAsOpening,
                    mcNameOverride,
                    mcGenderOverride,
                    nsfwMode,
                    enableCultivation,
                    cultivationConfig: enableCultivation ? cultivationConfig : undefined,
                    baseSettings,
                }
            );

            if (mode === 'play' && onPlayImmediately) {
                onClose();
                onPlayImmediately(worldSettings, playerAvatarData);
            } else {
                onApplyToSetup({ worldSettings, playerAvatarData });
                onClose();
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleLoadSavedCard = (item: SavedSillyTavernCard) => {
        applyParsedCardToState(item.rawCard, item.translatedCard, item.id, item.defaultRole);
        notify?.(`Đã mở Card "${item.name}" từ Thư viện.`, 'info');
    };

    const handleDeleteSavedCard = async (id: string) => {
        try {
            await deleteSillyTavernCardFromIndexedDB(id);
            if (activeLibraryId === id) {
                setActiveLibraryId(null);
            }
            setConfirmDeleteId(null);
            await refreshLibrary();
            notify?.('Đã xóa Card khỏi Thư viện cục bộ.', 'success');
        } catch (err) {
            notify?.(`Lỗi xóa Card: ${err instanceof Error ? err.message : String(err)}`, 'error');
        }
    };

    const filteredLibrary = useMemo(() => {
        const q = librarySearch.trim().toLowerCase();
        if (!q) return libraryCards;
        return libraryCards.filter(
            (item) =>
                item.name.toLowerCase().includes(q) ||
                (item.rawCard.creator || '').toLowerCase().includes(q) ||
                item.rawCard.tags.some((t) => t.toLowerCase().includes(q))
        );
    }, [libraryCards, librarySearch]);

    const onDrop = (e: React.DragEvent<HTMLDivElement>) => {
        e.preventDefault();
        setIsDragging(false);
        const file = e.dataTransfer.files?.[0];
        if (file) handleFileProcess(file);
    };

    const onFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) handleFileProcess(file);
        e.target.value = '';
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Character Card SillyTavern"
            maxWidth="max-w-5xl"
            hideDefaultFooter
        >
            <div className="space-y-4">
                {/* Thanh chuyển Tab */}
                <div className="flex items-center justify-between gap-3 border-b border-slate-700/80 pb-3 flex-wrap">
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setActiveTab('import')}
                            className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                                activeTab === 'import'
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                        >
                            <Upload className="w-4 h-4" />
                            <span>Nạp & Cấu hình Card</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                setActiveTab('library');
                                refreshLibrary();
                            }}
                            className={`px-3.5 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap ${
                                activeTab === 'library'
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                            }`}
                        >
                            <Library className="w-4 h-4" />
                            <span>Thư viện Card ({libraryCards.length})</span>
                        </button>
                    </div>

                    {rawCard && activeTab === 'import' && (
                        <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            className="text-xs font-medium text-sky-300 hover:text-sky-200 underline underline-offset-4 whitespace-nowrap"
                        >
                            Chọn file Card khác (.png / .json)
                        </button>
                    )}
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept=".png,.json,image/png,application/json"
                        onChange={onFileSelect}
                        className="hidden"
                    />
                </div>

                {/* TAB 1: NẠP & CẤU HÌNH CARD */}
                {activeTab === 'import' && (
                    <div className="space-y-4">
                        {!displayCard ? (
                            <div
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setIsDragging(true);
                                }}
                                onDragLeave={() => setIsDragging(false)}
                                onDrop={onDrop}
                                onClick={() => fileInputRef.current?.click()}
                                className={`cursor-pointer border-2 border-dashed rounded-xl p-8 sm:p-12 text-center transition-colors ${
                                    isDragging
                                        ? 'border-indigo-400 bg-indigo-950/30'
                                        : 'border-slate-600 bg-slate-900/60 hover:border-indigo-500/70 hover:bg-slate-800/60'
                                }`}
                            >
                                {isParsingFile ? (
                                    <div className="flex flex-col items-center gap-3 text-indigo-300">
                                        <Loader2 className="w-10 h-10 animate-spin" />
                                        <p className="text-sm font-medium">
                                            Đang giải mã dữ liệu nhân vật & trích xuất ảnh PNG...
                                        </p>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center gap-3">
                                        <div className="w-14 h-14 rounded-2xl bg-indigo-950/70 border border-indigo-700/60 flex items-center justify-center text-indigo-300">
                                            <ImagePlus className="w-7 h-7" />
                                        </div>
                                        <div>
                                            <p className="text-base font-semibold text-slate-100">
                                                Kéo thả hoặc nhấn để chọn Character Card SillyTavern
                                            </p>
                                            <p className="mt-1 text-xs text-slate-400">
                                                Hỗ trợ ảnh <span className="font-mono text-slate-200">.png</span> (V1 / V2 / V3 nhúng chunk chara, ccv3) và file <span className="font-mono text-slate-200">.json</span>
                                            </p>
                                        </div>
                                        {libraryCards.length > 0 && (
                                            <button
                                                type="button"
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    setActiveTab('library');
                                                }}
                                                className="mt-2 text-xs text-amber-300 hover:text-amber-200 underline underline-offset-4"
                                            >
                                                Hoặc mở {libraryCards.length} Card đã lưu trong Thư viện
                                            </button>
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                                {/* Cột trái: Ảnh chân dung 3:4 & Metadata gọn */}
                                <div className="lg:col-span-4 space-y-3">
                                    <div className="aspect-[3/4] w-full max-w-[260px] mx-auto rounded-xl overflow-hidden border border-slate-700 bg-slate-900 shadow-lg">
                                        <CardPortrait src={displayCard.avatarDataUrl} name={displayCard.name} />
                                    </div>
                                    <div className="text-center lg:text-left space-y-1">
                                        <h3 className="text-lg font-bold text-amber-300 break-words">
                                            {displayCard.name}
                                        </h3>
                                        <p className="text-xs text-slate-400">
                                            Chuẩn {displayCard.specVersion.toUpperCase()} · {loreEntriesCount} mục Lorebook
                                            {displayCard.creator ? ` · Tác giả: ${displayCard.creator}` : ''}
                                        </p>
                                        {displayCard.tags.length > 0 && (
                                            <p className="text-xs text-slate-300 leading-relaxed">
                                                {displayCard.tags.slice(0, 6).join(' · ')}
                                            </p>
                                        )}
                                    </div>

                                    {/* Khối Dịch thuật AI */}
                                    <div className="p-3 rounded-lg bg-slate-900/90 border border-slate-700/80 space-y-2.5">
                                        <div className="flex items-center justify-between gap-2">
                                            <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                                                <Languages className="w-4 h-4 text-sky-400" />
                                                <span>Ngôn ngữ Card</span>
                                            </span>
                                            {translatedCard && (
                                                <div className="flex items-center gap-1 text-xs">
                                                    <button
                                                        type="button"
                                                        onClick={() => setViewingTranslated(true)}
                                                        className={`px-2 py-0.5 rounded ${
                                                            viewingTranslated
                                                                ? 'bg-sky-600 text-white'
                                                                : 'bg-slate-800 text-slate-400'
                                                        }`}
                                                    >
                                                        Tiếng Việt
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setViewingTranslated(false)}
                                                        className={`px-2 py-0.5 rounded ${
                                                            !viewingTranslated
                                                                ? 'bg-sky-600 text-white'
                                                                : 'bg-slate-800 text-slate-400'
                                                        }`}
                                                    >
                                                        Bản gốc
                                                    </button>
                                                </div>
                                            )}
                                        </div>

                                        {!translatedCard ? (
                                            <>
                                                <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={shouldAutoTranslate}
                                                        onChange={(e) => setShouldAutoTranslate(e.target.checked)}
                                                        className="mt-0.5 rounded border-slate-600 bg-slate-800 text-indigo-500"
                                                    />
                                                    <span>Tự động dịch sang tiếng Việt bằng AI khi nạp vào game</span>
                                                </label>
                                                <Button
                                                    type="button"
                                                    variant="secondary"
                                                    size="sm"
                                                    onClick={handleTranslateNow}
                                                    isLoading={isTranslating}
                                                    loadingText="Đang dịch Card..."
                                                    className="w-full"
                                                >
                                                    <Globe className="w-3.5 h-3.5 mr-1.5" />
                                                    Dịch xem trước ngay bằng AI
                                                </Button>
                                            </>
                                        ) : (
                                            <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                                                <Check className="w-3.5 h-3.5" />
                                                <span>Đã có bản dịch tiếng Việt mượt mà.</span>
                                            </p>
                                        )}

                                        {apiStatus && (
                                            <div className="p-2.5 rounded bg-slate-950/90 border border-slate-700 text-[11px] font-mono text-slate-300 space-y-1">
                                                <div className="text-sky-300 font-semibold">
                                                    {apiStatus.sourceLabel} · {apiStatus.keyOrderLabel} · {apiStatus.modelLabel}
                                                </div>
                                                <div className="flex items-center justify-between text-slate-400">
                                                    <span>Thời gian: {apiStatus.elapsedSeconds}s</span>
                                                    <span>
                                                        {apiStatus.state === 'running'
                                                            ? 'Đang chạy...'
                                                            : apiStatus.state === 'done'
                                                                ? 'Hoàn tất'
                                                                : 'Lỗi'}
                                                    </span>
                                                </div>
                                                <div className="text-slate-400 truncate" title={apiStatus.purpose}>
                                                    Mục đích: {apiStatus.purpose}
                                                </div>
                                                {apiStatus.detail && (
                                                    <div
                                                        className={
                                                            apiStatus.state === 'error'
                                                                ? 'text-red-300'
                                                                : 'text-emerald-300'
                                                        }
                                                    >
                                                        {apiStatus.detail}
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Cột phải: Vai trò, Bối cảnh, First Message & Tùy chọn */}
                                <div className="lg:col-span-8 space-y-4">
                                    {/* Chọn vai trò MC / NPC */}
                                    <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-700/80 space-y-3">
                                        <div className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
                                            <SlidersHorizontal className="w-3.5 h-3.5 text-amber-400" />
                                            <span>Vai trò nhân vật trên Card trong thế giới</span>
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setRole('npc');
                                                    if (!mcNameOverride.trim() || mcNameOverride === displayCard.name) {
                                                        setMcNameOverride(
                                                            baseSettings?.playerName && baseSettings.playerName !== 'Người chơi'
                                                                ? baseSettings.playerName
                                                                : 'Lữ Khách'
                                                        );
                                                    }
                                                }}
                                                className={`p-3 rounded-lg border text-left transition-colors ${
                                                    role === 'npc'
                                                        ? 'border-indigo-400 bg-indigo-950/50 text-white'
                                                        : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-500'
                                                }`}
                                            >
                                                <div className="flex items-center gap-2 font-semibold text-sm">
                                                    <Users className="w-4 h-4 text-sky-400 shrink-0" />
                                                    <span>Làm NPC đồng hành</span>
                                                </div>
                                                <p className="mt-1 text-xs text-slate-400">
                                                    Bạn nhập vai MC tự tạo và tương tác với {displayCard.name}. Ảnh Card làm Avatar NPC.
                                                </p>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setRole('mc');
                                                    if (!mcNameOverride.trim() || mcNameOverride === 'Lữ Khách' || mcNameOverride === baseSettings?.playerName) {
                                                        setMcNameOverride(displayCard.name);
                                                    }
                                                }}
                                                className={`p-3 rounded-lg border text-left transition-colors ${
                                                    role === 'mc'
                                                        ? 'border-indigo-400 bg-indigo-950/50 text-white'
                                                        : 'border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-500'
                                                }`}
                                            >
                                                <div className="flex items-center gap-2 font-semibold text-sm">
                                                    <User className="w-4 h-4 text-emerald-400 shrink-0" />
                                                    <span>Làm Nhân vật chính (MC)</span>
                                                </div>
                                                <p className="mt-1 text-xs text-slate-400">
                                                    Nhập vai trực tiếp thành {effectiveMcName}. Ảnh Card làm Avatar MC.
                                                </p>
                                            </button>
                                        </div>

                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-700/60">
                                            <div className="sm:col-span-2">
                                                <label className="block text-xs text-slate-400 mb-1">
                                                    {role === 'mc'
                                                        ? 'Tên Nhân Vật Chính (MC)'
                                                        : 'Tên Nhân Vật Chính (MC của bạn)'}
                                                </label>
                                                <input
                                                    type="text"
                                                    value={mcNameOverride}
                                                    onChange={(e) => setMcNameOverride(e.target.value)}
                                                    placeholder={
                                                        role === 'mc'
                                                            ? `Mặc định theo Card: ${displayCard.name}`
                                                            : 'VD: Lâm Phong, Lữ Khách...'
                                                    }
                                                    className="w-full px-3 py-1.5 text-sm bg-slate-800 border border-slate-600 rounded-md text-slate-100 focus:outline-none focus:border-indigo-500"
                                                />
                                            </div>
                                            <div>
                                                <label className="block text-xs text-slate-400 mb-1">
                                                    Giới tính MC
                                                </label>
                                                <select
                                                    value={mcGenderOverride}
                                                    onChange={(e) =>
                                                        setMcGenderOverride(
                                                            e.target.value as 'Nam' | 'Nữ' | 'Khác'
                                                        )
                                                    }
                                                    className="w-full px-3 py-1.5 text-sm bg-slate-800 border border-slate-600 rounded-md text-slate-100 focus:outline-none focus:border-indigo-500"
                                                >
                                                    <option value="Nam">Nam</option>
                                                    <option value="Nữ">Nữ</option>
                                                    <option value="Khác">Khác</option>
                                                </select>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Chọn & xem trước First Message / Alternate Greetings */}
                                    {allGreetings.length > 0 && (
                                        <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-700/80 space-y-2.5">
                                            <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                                                    Lời mở đầu (First Message)
                                                </span>
                                                {allGreetings.length > 1 && (
                                                    <select
                                                        value={selectedGreetingIndex}
                                                        onChange={(e) =>
                                                            setSelectedGreetingIndex(Number(e.target.value))
                                                        }
                                                        className="px-2.5 py-1 text-xs bg-slate-800 border border-slate-600 rounded text-slate-200 focus:outline-none focus:border-indigo-500"
                                                    >
                                                        {allGreetings.map((_, idx) => (
                                                            <option key={idx} value={idx}>
                                                                {idx === 0
                                                                    ? 'Lời mở đầu chính (#1)'
                                                                    : `Lời mở đầu thay thế #${idx + 1}`}
                                                            </option>
                                                        ))}
                                                    </select>
                                                )}
                                            </div>
                                            <div className="max-h-36 overflow-y-auto custom-scrollbar p-2.5 rounded-lg bg-slate-950/70 border border-slate-800 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
                                                {currentGreetingPreview}
                                            </div>
                                        </div>
                                    )}

                                    {/* Mô tả nhân vật & Bối cảnh tóm tắt */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-700/70">
                                            <div className="text-xs font-semibold text-slate-300 mb-1">
                                                Hồ sơ & Tính cách
                                            </div>
                                            <div className="max-h-24 overflow-y-auto custom-scrollbar text-xs text-slate-400 whitespace-pre-wrap leading-relaxed">
                                                {replaceSillyTavernMacros(
                                                    displayCard.description || displayCard.personality || 'Không có mô tả.',
                                                    displayCard.name,
                                                    effectiveMcName
                                                )}
                                            </div>
                                        </div>
                                        <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-700/70">
                                            <div className="text-xs font-semibold text-slate-300 mb-1 flex items-center justify-between">
                                                <span>Bối cảnh & Lorebook</span>
                                                <span className="text-[11px] font-normal text-indigo-300 flex items-center gap-1">
                                                    <BookOpen className="w-3 h-3" />
                                                    {loreEntriesCount} mục
                                                </span>
                                            </div>
                                            <div className="max-h-24 overflow-y-auto custom-scrollbar text-xs text-slate-400 whitespace-pre-wrap leading-relaxed">
                                                {replaceSillyTavernMacros(
                                                    displayCard.scenario || 'Không có mô tả kịch bản riêng.',
                                                    displayCard.name,
                                                    effectiveMcName
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Các tùy chọn chuyển đổi */}
                                    <div className="p-3.5 rounded-xl bg-slate-900/70 border border-slate-700/80 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-slate-200">
                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={useFirstMessageAsOpening}
                                                onChange={(e) => setUseFirstMessageAsOpening(e.target.checked)}
                                                disabled={allGreetings.length === 0}
                                                className="rounded border-slate-600 bg-slate-800 text-indigo-500"
                                            />
                                            <span>Dùng First Message làm lời kể Lượt 1</span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={includeLorebook}
                                                onChange={(e) => setIncludeLorebook(e.target.checked)}
                                                disabled={loreEntriesCount === 0}
                                                className="rounded border-slate-600 bg-slate-800 text-indigo-500"
                                            />
                                            <span>Nạp Lorebook thành Tri thức ({loreEntriesCount})</span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={nsfwMode}
                                                onChange={(e) => setNsfwMode(e.target.checked)}
                                                className="rounded border-slate-600 bg-slate-800 text-rose-500"
                                            />
                                            <span>Bật chế độ 18+ (NSFW)</span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer">
                                            <input
                                                type="checkbox"
                                                checked={enableCultivation}
                                                onChange={(e) => setEnableCultivation(e.target.checked)}
                                                className="rounded border-slate-600 bg-slate-800 text-amber-500"
                                            />
                                            <span>Kích hoạt hệ thống Tu Luyện</span>
                                        </label>

                                        <label className="flex items-center gap-2 cursor-pointer sm:col-span-2">
                                            <input
                                                type="checkbox"
                                                checked={saveToLibrary}
                                                onChange={(e) => setSaveToLibrary(e.target.checked)}
                                                className="rounded border-slate-600 bg-slate-800 text-emerald-500"
                                            />
                                            <span>Lưu Card này vào Thư viện cục bộ để chơi lại nhanh</span>
                                        </label>
                                    </div>

                                    {enableCultivation && (
                                        <SillyTavernCultivationSetupPanel
                                            value={cultivationConfig}
                                            onChange={setCultivationConfig}
                                            worldContext={cultivationWorldContext}
                                            notify={notify}
                                            disabled={isSubmitting || isTranslating}
                                        />
                                    )}
                                </div>
                            </div>
                        )}

                        {parseError && (
                            <div className="p-3 rounded-lg bg-red-950/60 border border-red-700/70 text-xs text-red-200">
                                {parseError}
                            </div>
                        )}
                    </div>
                )}

                {/* TAB 2: THƯ VIỆN CARD */}
                {activeTab === 'library' && (
                    <div className="space-y-4">
                        <div className="flex items-center gap-2">
                            <div className="relative flex-1">
                                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={librarySearch}
                                    onChange={(e) => setLibrarySearch(e.target.value)}
                                    placeholder="Tìm theo tên nhân vật, tác giả hoặc tag..."
                                    className="w-full pl-9 pr-3 py-2 text-sm bg-slate-900 border border-slate-700 rounded-lg text-slate-100 focus:outline-none focus:border-indigo-500"
                                />
                            </div>
                            <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                    setActiveTab('import');
                                    setTimeout(() => fileInputRef.current?.click(), 50);
                                }}
                                className="whitespace-nowrap"
                            >
                                <Upload className="w-4 h-4 mr-1.5" />
                                Thêm Card
                            </Button>
                        </div>

                        {isLoadingLibrary ? (
                            <div className="py-12 flex items-center justify-center text-slate-400 gap-2 text-sm">
                                <Loader2 className="w-5 h-5 animate-spin" />
                                <span>Đang tải Thư viện Card...</span>
                            </div>
                        ) : filteredLibrary.length === 0 ? (
                            <div className="py-12 text-center border border-dashed border-slate-700 rounded-xl bg-slate-900/40 space-y-2">
                                <p className="text-sm text-slate-300">
                                    {libraryCards.length === 0
                                        ? 'Thư viện Card chưa có nhân vật nào.'
                                        : 'Không tìm thấy Card khớp với từ khóa.'}
                                </p>
                                <p className="text-xs text-slate-400">
                                    Hãy nạp file ảnh PNG hoặc JSON ở tab "Nạp & Cấu hình Card" để lưu vào đây.
                                </p>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5 max-h-[55vh] overflow-y-auto custom-scrollbar pr-1">
                                {filteredLibrary.map((item) => {
                                    const loreCount = item.rawCard.characterBook?.entries?.length || 0;
                                    const isConfirmingDelete = confirmDeleteId === item.id;
                                    return (
                                        <div
                                            key={item.id}
                                            className="rounded-xl border border-slate-700/80 bg-slate-900/80 overflow-hidden flex flex-col"
                                        >
                                            <div className="flex gap-3 p-3 flex-1">
                                                <div className="w-20 aspect-[3/4] rounded-lg overflow-hidden bg-slate-800 shrink-0 border border-slate-700">
                                                    <CardPortrait src={item.avatarDataUrl} name={item.name} />
                                                </div>
                                                <div className="min-w-0 flex-1 flex flex-col justify-between">
                                                    <div>
                                                        <h4 className="font-bold text-sm text-amber-300 truncate">
                                                            {item.name}
                                                        </h4>
                                                        <p className="text-[11px] text-slate-400 mt-0.5">
                                                            {item.defaultRole === 'mc' ? 'Vai trò MC' : 'Vai trò NPC'} · {loreCount} Lore
                                                            {item.isTranslated ? ' · Đã dịch Việt' : ''}
                                                        </p>
                                                        <p className="text-xs text-slate-300 line-clamp-3 mt-1.5 leading-relaxed">
                                                            {(item.translatedCard || item.rawCard).description ||
                                                                (item.translatedCard || item.rawCard).scenario ||
                                                                'Chưa có mô tả.'}
                                                        </p>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="px-3 py-2 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between gap-2">
                                                {isConfirmingDelete ? (
                                                    <div className="flex items-center justify-between w-full gap-2 text-xs">
                                                        <span className="text-red-300">Xác nhận xóa?</span>
                                                        <div className="flex items-center gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => handleDeleteSavedCard(item.id)}
                                                                className="px-2.5 py-1 rounded bg-red-600 hover:bg-red-700 text-white font-medium"
                                                            >
                                                                Xóa
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => setConfirmDeleteId(null)}
                                                                className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200"
                                                            >
                                                                Hủy
                                                            </button>
                                                        </div>
                                                    </div>
                                                ) : (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => setConfirmDeleteId(item.id)}
                                                            className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors"
                                                            title="Xóa Card"
                                                        >
                                                            <Trash2 className="w-4 h-4" />
                                                        </button>
                                                        <Button
                                                            type="button"
                                                            size="sm"
                                                            variant="primary"
                                                            onClick={() => handleLoadSavedCard(item)}
                                                            className="text-xs py-1 px-3"
                                                        >
                                                            Chọn nạp Card
                                                        </Button>
                                                    </>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* Thanh hành động chân Modal */}
                <div className="pt-3 border-t border-slate-700/80 flex flex-wrap items-center justify-end gap-2.5">
                    <Button type="button" variant="secondary" onClick={onClose}>
                        Đóng
                    </Button>
                    {activeTab === 'import' && rawCard && (
                        <>
                            <Button
                                type="button"
                                variant={onPlayImmediately ? 'secondary' : 'primary'}
                                onClick={() => handleFinalize('setup')}
                                isLoading={isSubmitting || isTranslating}
                                loadingText="Đang xử lý..."
                                disabled={isParsingFile}
                            >
                                {onPlayImmediately ? 'Chỉnh sửa ở Tạo Thế Giới' : 'Áp dụng vào Tạo Thế Giới'}
                            </Button>
                            {onPlayImmediately && (
                                <Button
                                    type="button"
                                    variant="primary"
                                    onClick={() => handleFinalize('play')}
                                    isLoading={isSubmitting || isTranslating}
                                    loadingText="Đang khởi tạo..."
                                    disabled={isParsingFile}
                                    className="bg-emerald-600 hover:bg-emerald-700"
                                >
                                    <Play className="w-4 h-4 mr-1.5" />
                                    Vào chơi ngay
                                </Button>
                            )}
                        </>
                    )}
                </div>
            </div>
        </Modal>
    );
};

export default SillyTavernCardModal;
