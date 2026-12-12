import React, { useState } from 'react';
import { MajorRealm, WorldSettings } from '../../types';
import { VIETNAMESE } from '../../constants';
import Button from '../ui/Button';
import CultivationAutoFiller from '../gameSetup/CultivationAutoFiller';
import { RealmSelector } from '../gameSetup/RealmSelector';
import { StreamingConsole } from '../gameSetup/StreamingConsole';
import { parseRealmString } from '../../utils/realmParser';
import { SillyTavernCultivationConfig } from '../../services/sillyTavernCardService';

const DEFAULT_MAJORS =
    'Cảnh giới 1 - Cảnh giới 2 - Cảnh giới 3 - Cảnh giới 4 - Cảnh giới 5 - Cảnh giới 6 - Cảnh giới 7 - Cảnh giới 8 - Cảnh giới 9 - Cảnh giới 10';
const DEFAULT_MINORS = 'Tầng 1 - Tầng 2 - Tầng 3 - Tầng 4 - Tầng 5 - Tầng 6 - Tầng 7 - Tầng 8 - Tầng 9 - Tầng 10';

export function createInitialSillyTavernCultivationConfig(
    baseSettings?: WorldSettings
): SillyTavernCultivationConfig {
    const majorRaw =
        baseSettings?.cultivationSystem?.majorRealmsRaw?.trim() || DEFAULT_MAJORS;
    const minorRaw =
        baseSettings?.cultivationSystem?.minorRealmsRaw?.trim() || DEFAULT_MINORS;
    const majors = parseRealmString(majorRaw);
    const minors = parseRealmString(minorRaw);
    const parsedMajors: MajorRealm[] =
        baseSettings?.cultivationSystem?.parsedMajors?.length
            ? baseSettings.cultivationSystem.parsedMajors
            : majors.map((name) => ({ name, levels: Math.max(1, minors.length) }));
    const parsedMinors: string[] =
        baseSettings?.cultivationSystem?.parsedMinors?.length
            ? baseSettings.cultivationSystem.parsedMinors
            : minors;

    const lowestRealm =
        majors.length > 0 && minors.length > 0
            ? `${majors[0]} ${minors[0]}`
            : majors[0] || '';
    const baseStarting = baseSettings?.canhGioiKhoiDau?.trim() || '';
    const startingRealm =
        baseStarting &&
        baseStarting !== VIETNAMESE.mortalRealmName &&
        majors.some((m) => baseStarting.startsWith(m))
            ? baseStarting
            : lowestRealm;

    return {
        majorRealmsRaw: majorRaw,
        minorRealmsRaw: minorRaw,
        parsedMajors,
        parsedMinors,
        isReady: parsedMajors.length > 0 && parsedMinors.length > 0,
        startingRealm,
    };
}

interface SillyTavernCultivationSetupPanelProps {
    value: SillyTavernCultivationConfig;
    onChange: (next: SillyTavernCultivationConfig) => void;
    worldContext: string;
    notify?: (
        message: string,
        type: 'success' | 'error' | 'info' | 'warning'
    ) => void;
    disabled?: boolean;
}

const SillyTavernCultivationSetupPanel: React.FC<SillyTavernCultivationSetupPanelProps> = ({
    value,
    onChange,
    worldContext,
    notify,
    disabled = false,
}) => {
    const [streamingText, setStreamingText] = useState('');
    const [isStreamingActive, setIsStreamingActive] = useState(false);

    const applyParsedSystem = (
        majorRaw: string,
        minorRaw: string,
        forceDefaultStartingRealm: boolean = false
    ) => {
        const majors = parseRealmString(majorRaw);
        const minors = parseRealmString(minorRaw);

        if (majors.length === 0 || minors.length === 0) {
            notify?.(
                'Vui lòng nhập ít nhất 1 Đại Cảnh Giới và 1 Tiểu Cảnh Giới hợp lệ (phân cách bằng dấu " - ").',
                'warning'
            );
            return;
        }

        const lowestRealm = `${majors[0]} ${minors[0]}`;
        const currentStarting = (value.startingRealm || '').trim();
        const matchesNewSystem =
            !forceDefaultStartingRealm &&
            currentStarting !== '' &&
            currentStarting !== VIETNAMESE.mortalRealmName &&
            majors.some((m) => currentStarting.startsWith(m));

        onChange({
            majorRealmsRaw: majorRaw,
            minorRealmsRaw: minorRaw,
            parsedMajors: majors.map((name) => ({ name, levels: minors.length })),
            parsedMinors: minors,
            isReady: true,
            startingRealm: matchesNewSystem ? currentStarting : lowestRealm,
        });

        notify?.(
            `Đã cập nhật hệ thống tu luyện (${majors.length} Đại Cảnh Giới, ${minors.length} Tiểu Cảnh Giới).`,
            'success'
        );
    };

    const isBusy = disabled || isStreamingActive;

    return (
        <div className="p-3.5 rounded-xl bg-slate-900/70 border border-indigo-500/30 space-y-3">
            <h4 className="text-xs font-bold text-indigo-300 uppercase tracking-wider">
                Thiết Lập Hệ Thống Tu Luyện
            </h4>

            <CultivationAutoFiller
                worldContext={worldContext}
                npcs={[]}
                onGenerated={(major, minor) => {
                    applyParsedSystem(major, minor, true);
                }}
                onNestedChange={() => {}}
                batchUpdateNPCs={() => {}}
                setStreamingText={setStreamingText}
                setIsStreamingActive={setIsStreamingActive}
            />

            {(isStreamingActive || streamingText) && (
                <StreamingConsole
                    streamingText={streamingText}
                    isStreamingActive={isStreamingActive}
                    onClose={() => setStreamingText('')}
                />
            )}

            <div className="space-y-1.5">
                <label
                    htmlFor="stMajorRealmsInput"
                    className="block text-xs font-medium text-slate-300"
                >
                    Đại Cảnh Giới (VD: Luyện Khí - Trúc Cơ - Kim Đan)
                </label>
                <textarea
                    id="stMajorRealmsInput"
                    value={value.majorRealmsRaw}
                    onChange={(e) =>
                        onChange({
                            ...value,
                            majorRealmsRaw: e.target.value,
                        })
                    }
                    rows={2}
                    disabled={isBusy}
                    className="w-full p-2 bg-slate-800 border border-slate-700 rounded text-xs sm:text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                    placeholder="Luyện Khí - Trúc Cơ - Kim Đan..."
                />
            </div>

            <div className="space-y-1.5">
                <label
                    htmlFor="stMinorRealmsInput"
                    className="block text-xs font-medium text-slate-300"
                >
                    Tiểu Cảnh Giới (VD: 1 Tầng - 9 Tầng hoặc Sơ Kỳ - Trung Kỳ - Hậu Kỳ)
                </label>
                <input
                    id="stMinorRealmsInput"
                    type="text"
                    value={value.minorRealmsRaw}
                    onChange={(e) =>
                        onChange({
                            ...value,
                            minorRealmsRaw: e.target.value,
                        })
                    }
                    disabled={isBusy}
                    className="w-full p-2 bg-slate-800 border border-slate-700 rounded text-xs sm:text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                    placeholder="1 Tầng - 9 Tầng hoặc Sơ Kỳ - Trung Kỳ - Hậu Kỳ"
                />
            </div>

            <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={isBusy}
                onClick={() =>
                    applyParsedSystem(value.majorRealmsRaw, value.minorRealmsRaw)
                }
                className="w-full"
            >
                Thiết Lập &amp; Cập Nhật Hệ Thống
            </Button>

            <RealmSelector
                label={VIETNAMESE.startingRealmLabel}
                id="stCanhGioiKhoiDauSelector"
                value={value.startingRealm || ''}
                onChange={(val) =>
                    onChange({
                        ...value,
                        startingRealm: val,
                    })
                }
                majorOptions={value.parsedMajors || []}
                minorOptions={value.parsedMinors || []}
                isReady={Boolean(value.isReady)}
            />
        </div>
    );
};

export default SillyTavernCultivationSetupPanel;
