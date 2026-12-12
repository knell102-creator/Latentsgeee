import { KnowledgeBase, NPC, PendingRealmMigration, RealmBaseStatDefinition } from '../types';
import { DEFAULT_TIERED_STATS, SUB_REALM_NAMES } from '../constants';
import { CultivationAutoFillerStreamService } from '../src/services/cultivationAutoFillerStreamService';
import { RealmParserService } from './RealmParserService';
import { parseRealmString } from '../utils/realmParser';
import { getEffectiveRealmSystem, realmManager } from './realmManager';
import { calculateRealmBaseStats } from '../utils/statsCalculationUtils';
import { parseRealm, ensureValidOrLowestRealm } from '../utils/realmUtils';
import { normalizeNpcRealmsApi } from './normalizeRealmService';
import { getApiSettings, getCurrentlyUsedApiKeyByCategory } from './apiService';
import { getModelChainForTask } from '../utils/modelFallback';

export interface RealmMigrationExecutionResult {
    updatedKb: KnowledgeBase;
    majorRealmsRaw: string;
    minorRealmsRaw: string;
    lowestRealm: string;
    displacedNpcNames: string[];
    normalizedRemainingCount: number;
    modelUsed: string;
}

const DEFAULT_FALLBACK_MAJORS = "Cảnh giới 1 - Cảnh giới 2 - Cảnh giới 3 - Cảnh giới 4 - Cảnh giới 5 - Cảnh giới 6 - Cảnh giới 7 - Cảnh giới 8 - Cảnh giới 9 - Cảnh giới 10";
const DEFAULT_FALLBACK_MINORS = SUB_REALM_NAMES.join(' - ');

function getCurrentApiMeta(): { sourceLabel: string; keyOrderLabel: string; modelLabel: string } {
    const settings = getApiSettings();
    const sourceLabel =
        settings.apiKeySource === 'system'
            ? 'Key Hệ Thống'
            : settings.apiKeySource === 'proxy'
                ? 'Proxy API'
                : 'Key Cá Nhân';

    let keyOrderLabel = sourceLabel;
    if (settings.apiKeySource === 'user') {
        const activeKey = getCurrentlyUsedApiKeyByCategory('main') || '';
        const keys = (settings.userApiKeys || []).filter((k) => k && k.trim() !== '');
        const idx = keys.indexOf(activeKey);
        keyOrderLabel = idx !== -1 ? `API Key #${idx + 1}` : 'Key Cá Nhân';
    }
    const modelLabel = getModelChainForTask('main', settings)[0] || 'main';
    return { sourceLabel, keyOrderLabel, modelLabel };
}

function applyStandardStatsToNpc(
    npc: any,
    realmName: string,
    majorRealms: string[],
    minorRealms: string[],
    currentRealmBaseStats: Record<string, RealmBaseStatDefinition> | undefined
) {
    const realmSystem = { majorRealms, minorRealms };
    const npcBase = calculateRealmBaseStats(realmName, majorRealms, currentRealmBaseStats, minorRealms);
    const parsed = parseRealm(realmName, realmSystem);
    const expectedThoNguyen = parsed.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsed.majorIndex);

    if (!npc.stats) {
        npc.stats = {};
    }
    npc.stats.baseMaxSinhLuc = npcBase.baseMaxSinhLuc;
    npc.stats.maxSinhLuc = npcBase.baseMaxSinhLuc + (npc.stats.permanentSinhLucBonus || 0);
    npc.stats.sinhLuc = npc.stats.maxSinhLuc;
    npc.stats.baseSucTanCong = npcBase.baseSucTanCong;
    npc.stats.sucTanCong = npcBase.baseSucTanCong;
    npc.stats.baseMaxLinhLuc = npcBase.baseMaxLinhLuc;
    npc.stats.maxLinhLuc = npcBase.baseMaxLinhLuc;
    npc.stats.linhLuc = npc.stats.maxLinhLuc;
    npc.stats.maxThoNguyen = expectedThoNguyen;
    npc.stats.thoNguyen = Math.min(
        typeof npc.stats.thoNguyen === 'number' && npc.stats.thoNguyen >= 1 ? npc.stats.thoNguyen : expectedThoNguyen,
        expectedThoNguyen
    );
    npc.stats.baseMaxKinhNghiem = npcBase.baseMaxKinhNghiem;
    npc.stats.maxKinhNghiem = npcBase.baseMaxKinhNghiem;
    if (typeof npc.stats.kinhNghiem !== 'number') {
        npc.stats.kinhNghiem = 0;
    } else {
        npc.stats.kinhNghiem = Math.min(npc.stats.kinhNghiem, npc.stats.maxKinhNghiem);
    }
}

function isLivingNpc(npc: any): boolean {
    if (!npc) return false;
    if (npc.isDead) return false;
    if (npc.stats && typeof npc.stats.thoNguyen === 'number' && npc.stats.thoNguyen < 1) return false;
    return true;
}

export interface RealmDraftAnalysisResult {
    majorRealmsRaw: string;
    minorRealmsRaw: string;
    modelUsed: string;
}

export function buildWorldRealmAnalysisContext(
    kb: KnowledgeBase,
    migration: PendingRealmMigration
): string {
    const workName = (migration.toOriginalWork || '').trim();
    const rawSummary = (kb.worldConfig?.originalStorySummary || '').trim();
    const newWorldSummary =
        rawSummary && (!workName || rawSummary.toLowerCase().includes(workName.toLowerCase()))
            ? rawSummary
            : `Thế giới hiện hành theo nguyên tác: ${workName}`;

    return `Nguyên tác / Thế giới mới: ${workName}\nBối cảnh: ${newWorldSummary}`;
}

/**
 * Bước 1 (Quan sát & Chỉnh sửa): Chỉ gọi AI phân tích hệ thống cảnh giới của thế giới mới
 * để hiển thị lên khung thiết lập cho người chơi quan sát và chỉnh sửa, chưa áp đặt vào KB.
 */
export async function analyzeNewWorldRealmDraft(params: {
    kb: KnowledgeBase;
    migration: PendingRealmMigration;
    onProgress?: (msg: string) => void;
    onChunk?: (text: string) => void;
}): Promise<RealmDraftAnalysisResult> {
    const { kb, migration, onProgress, onChunk } = params;
    const startTime = Date.now();
    const apiMeta = getCurrentApiMeta();

    onProgress?.(
        `[${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel} | ${apiMeta.modelLabel}] Đang phân tích nguyên tác "${migration.toOriginalWork}" để gợi ý hệ thống cảnh giới...`
    );

    const worldContextPrompt = buildWorldRealmAnalysisContext(kb, migration);

    console.log(
        `[API CALL INFO] Nguồn: ${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel} : ${apiMeta.modelLabel} : 0.0s : Phân tích hệ thống cảnh giới thế giới mới (${migration.toOriginalWork}) : services/worldRealmMigrationService.ts`
    );

    const generated = await CultivationAutoFillerStreamService.fillCultivationSystemStream(
        worldContextPrompt,
        onChunk
    );

    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(
        `[API CALL INFO] Nguồn: ${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel} : ${apiMeta.modelLabel} : ${elapsedSec}s : Hoàn tất phân tích gợi ý hệ thống cảnh giới (${migration.toOriginalWork}) : services/worldRealmMigrationService.ts`
    );

    const majorRealmsRaw = (generated?.majorRealmsRaw || DEFAULT_FALLBACK_MAJORS).trim();
    const minorRealmsRaw = (generated?.minorRealmsRaw || DEFAULT_FALLBACK_MINORS).trim();

    return {
        majorRealmsRaw,
        minorRealmsRaw,
        modelUsed: apiMeta.modelLabel,
    };
}

/**
 * Bước 2 (Áp đặt & Chuẩn hóa): Sau khi người chơi chỉnh sửa xong và bấm nút thiết lập,
 * tiến hành ghi đè hệ thống cảnh giới mới vào KB, đưa MC & NPC bị dịch chuyển về cảnh giới thấp nhất
 * và chuẩn hóa thực lực các NPC còn lại.
 */
export async function applyNewWorldRealmSystem(params: {
    kb: KnowledgeBase;
    migration: PendingRealmMigration;
    majorRealmsRaw: string;
    minorRealmsRaw: string;
    onProgress?: (msg: string) => void;
}): Promise<RealmMigrationExecutionResult> {
    const { kb, migration, onProgress } = params;
    const startTime = Date.now();
    const apiMeta = getCurrentApiMeta();

    const majorRealmsRaw = (params.majorRealmsRaw || DEFAULT_FALLBACK_MAJORS).trim();
    const minorRealmsRaw = (params.minorRealmsRaw || DEFAULT_FALLBACK_MINORS).trim();

    let newMajorRealms = RealmParserService.parseMajorRealms(majorRealmsRaw);
    if (newMajorRealms.length === 0) {
        newMajorRealms = RealmParserService.parseMajorRealms(DEFAULT_FALLBACK_MAJORS);
    }

    let newMinorRealms = parseRealmString(minorRealmsRaw);
    if (newMinorRealms.length === 0) {
        newMinorRealms = RealmParserService.parseMinorRealms(minorRealmsRaw);
    }
    if (newMinorRealms.length === 0) {
        newMinorRealms = [...SUB_REALM_NAMES];
    }

    // Tạo bản sao KB để ghi đè hệ thống cảnh giới mới
    const newKb: KnowledgeBase = {
        ...kb,
        playerStats: kb.playerStats ? { ...kb.playerStats } : kb.playerStats,
        discoveredNPCs: (kb.discoveredNPCs || []).map((n) => ({ ...n, stats: n.stats ? { ...n.stats } : undefined })),
        wives: (kb.wives || []).map((w) => ({ ...w, stats: w.stats ? { ...w.stats } : undefined })),
        slaves: (kb.slaves || []).map((s) => ({ ...s, stats: s.stats ? { ...s.stats } : undefined })),
        prisoners: (kb.prisoners || []).map((p) => ({ ...p, stats: p.stats ? { ...p.stats } : undefined })),
        companions: (kb.companions || []).map((c) => ({ ...c, stats: c.stats ? { ...c.stats } : undefined })),
        pendingRealmMigration: undefined,
    };

    const newBaseStatsMap: Record<string, RealmBaseStatDefinition> = {};
    newMajorRealms.forEach((realmName, index) => {
        const tier = DEFAULT_TIERED_STATS[Math.min(index, DEFAULT_TIERED_STATS.length - 1)];
        newBaseStatsMap[realmName] = {
            ...tier,
            expBase: tier.hpBase,
            expInc: tier.hpInc,
        };
    });

    newKb.realmProgressionList = newMajorRealms;
    newKb.minorRealmProgressionList = newMinorRealms;
    newKb.currentRealmBaseStats = newBaseStatsMap;

    const lowestRealm = realmManager.getBaseRealm(newKb);
    newKb.worldRealmBase = lowestRealm;

    if (newKb.worldConfig) {
        const playerRace = (newKb.worldConfig.playerRace || 'Nhân Tộc').trim() || 'Nhân Tộc';
        const existingRaceSystems = newKb.worldConfig.raceCultivationSystems || [];
        newKb.worldConfig = {
            ...newKb.worldConfig,
            isCultivationEnabled: true,
            canhGioiKhoiDau: lowestRealm,
            cultivationSystem: {
                majorRealmsRaw,
                minorRealmsRaw,
                parsedMajors: newMajorRealms.map((name) => ({ name, levels: 1, description: '' })),
                parsedMinors: newMinorRealms,
                isReady: true,
            },
            raceCultivationSystems: [
                {
                    id: `migrated-${Date.now()}`,
                    raceName: playerRace,
                    realmSystem: majorRealmsRaw,
                },
                ...existingRaceSystems.filter((s) => s.raceName !== playerRace),
            ],
        };
    }

    // 1. Đưa MC về cảnh giới thấp nhất của hệ thống mới + đồng bộ chỉ số chuẩn
    if (newKb.playerStats && !newKb.playerStats.isDead && (newKb.playerStats.thoNguyen === undefined || newKb.playerStats.thoNguyen >= 1)) {
        const mcBase = calculateRealmBaseStats(lowestRealm, newMajorRealms, newBaseStatsMap, newMinorRealms);
        const parsedMc = parseRealm(lowestRealm, { majorRealms: newMajorRealms, minorRealms: newMinorRealms });
        const expectedMcThoNguyen = parsedMc.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsedMc.majorIndex);

        newKb.playerStats.realm = lowestRealm;
        newKb.playerStats.hieuUngBinhCanh = false;
        newKb.playerStats.baseMaxSinhLuc = mcBase.baseMaxSinhLuc;
        newKb.playerStats.maxSinhLuc = mcBase.baseMaxSinhLuc + (newKb.playerStats.permanentSinhLucBonus || 0);
        newKb.playerStats.sinhLuc = Math.min(newKb.playerStats.sinhLuc, newKb.playerStats.maxSinhLuc);
        newKb.playerStats.baseSucTanCong = mcBase.baseSucTanCong;
        newKb.playerStats.sucTanCong = mcBase.baseSucTanCong;
        newKb.playerStats.baseMaxLinhLuc = mcBase.baseMaxLinhLuc;
        newKb.playerStats.maxLinhLuc = mcBase.baseMaxLinhLuc;
        newKb.playerStats.linhLuc = Math.min(newKb.playerStats.linhLuc, newKb.playerStats.maxLinhLuc);
        newKb.playerStats.maxThoNguyen = expectedMcThoNguyen;
        newKb.playerStats.thoNguyen = Math.min(
            typeof newKb.playerStats.thoNguyen === 'number' && newKb.playerStats.thoNguyen >= 1
                ? newKb.playerStats.thoNguyen
                : expectedMcThoNguyen,
            expectedMcThoNguyen
        );
        newKb.playerStats.baseMaxKinhNghiem = mcBase.baseMaxSinhLuc;
        newKb.playerStats.maxKinhNghiem = mcBase.baseMaxSinhLuc;
        newKb.playerStats.kinhNghiem = Math.min(newKb.playerStats.kinhNghiem || 0, newKb.playerStats.maxKinhNghiem);
    }

    // 2. Xác định các NPC bị dịch chuyển cùng MC -> đưa về cảnh giới thấp nhất của hệ thống mới
    const displacedSet = new Set<string>(migration.displacedNpcIds || []);
    const displacedNpcNamesSet = new Set<string>();
    const remainingUniqueNpcs = new Map<string, NPC>();

    const processNpcLists = (list: any[] | undefined) => {
        if (!list) return;
        for (const npc of list) {
            if (!isLivingNpc(npc)) continue;
            if (npc.id && displacedSet.has(npc.id)) {
                npc.realm = lowestRealm;
                applyStandardStatsToNpc(npc, lowestRealm, newMajorRealms, newMinorRealms, newBaseStatsMap);
                if (npc.name) displacedNpcNamesSet.add(npc.name);
            } else if (npc.id && !remainingUniqueNpcs.has(npc.id)) {
                remainingUniqueNpcs.set(npc.id, npc);
            }
        }
    };

    processNpcLists(newKb.discoveredNPCs);
    processNpcLists(newKb.wives);
    processNpcLists(newKb.slaves);
    processNpcLists(newKb.prisoners);
    processNpcLists(newKb.companions);

    // 3. Các NPC còn lại tiến hành chuẩn hóa thực lực như bình thường theo hệ thống cảnh giới mới
    const effectiveSystem = getEffectiveRealmSystem(newKb);
    const newValidRealms = new Set<string>();
    effectiveSystem.majorRealms.forEach((major) => {
        newValidRealms.add(major);
        effectiveSystem.minorRealms.forEach((minor) => {
            newValidRealms.add(`${major} ${minor}`);
        });
    });

    const remainingNpcs = Array.from(remainingUniqueNpcs.values());
    const remainingNeedRealmApi: NPC[] = [];

    for (const npc of remainingNpcs) {
        const repaired = ensureValidOrLowestRealm(npc.realm || '', newKb);
        if (repaired !== npc.realm) {
            npc.realm = repaired;
        }
        if (!newValidRealms.has(npc.realm || '')) {
            remainingNeedRealmApi.push(npc);
        }
    }

    let finalModelUsed = apiMeta.modelLabel;

    if (remainingNeedRealmApi.length > 0) {
        // Nghỉ 15s giữa API phân tích hệ thống cảnh giới và API chuẩn hóa cảnh giới NPC còn lại để tránh 429
        for (let remaining = 15; remaining > 0; remaining--) {
            onProgress?.(
                `[${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel}] Đã thiết lập hệ thống cảnh giới mới! Nghỉ ${remaining}s tránh 429 trước khi chuẩn hóa ${remainingNeedRealmApi.length} NPC còn lại...`
            );
            await new Promise((resolve) => setTimeout(resolve, 1000));
        }

        onProgress?.(
            `[${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel}] Đang chuẩn hóa thực lực cho ${remainingNeedRealmApi.length} NPC còn lại theo hệ thống cảnh giới mới...`
        );

        const normRes = await normalizeNpcRealmsApi(newKb, remainingNeedRealmApi);
        if (normRes.modelUsed) {
            finalModelUsed = normRes.modelUsed;
        }

        if (normRes.results && normRes.results.length > 0) {
            const applyAiRealmUpdates = (list: any[] | undefined) => {
                if (!list) return;
                for (const npc of list) {
                    if (!npc?.id || displacedSet.has(npc.id) || !isLivingNpc(npc)) continue;
                    const match = normRes.results.find(
                        (r: any) =>
                            (r.id && npc.id && r.id.trim() === npc.id.trim()) ||
                            (r.name && npc.name && r.name.trim().toLowerCase() === npc.name.trim().toLowerCase())
                    );
                    if (match?.newRealm) {
                        npc.realm = ensureValidOrLowestRealm(match.newRealm, newKb);
                    }
                }
            };
            applyAiRealmUpdates(newKb.discoveredNPCs);
            applyAiRealmUpdates(newKb.wives);
            applyAiRealmUpdates(newKb.slaves);
            applyAiRealmUpdates(newKb.prisoners);
            applyAiRealmUpdates(newKb.companions);
        }
    }

    // Đồng bộ chỉ số cơ học chuẩn cho toàn bộ NPC còn lại theo hệ thống cảnh giới mới
    const syncRemainingStats = (list: any[] | undefined) => {
        if (!list) return;
        for (const npc of list) {
            if (!isLivingNpc(npc)) continue;
            if (npc.id && displacedSet.has(npc.id)) continue;
            const targetRealm = newValidRealms.has(npc.realm || '')
                ? npc.realm
                : lowestRealm;
            npc.realm = targetRealm;
            applyStandardStatsToNpc(npc, targetRealm, newMajorRealms, newMinorRealms, newBaseStatsMap);
        }
    };

    syncRemainingStats(newKb.discoveredNPCs);
    syncRemainingStats(newKb.wives);
    syncRemainingStats(newKb.slaves);
    syncRemainingStats(newKb.prisoners);
    syncRemainingStats(newKb.companions);

    const totalSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(
        `[API CALL INFO] Nguồn: ${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel} : ${finalModelUsed} : ${totalSec}s : Hoàn tất chuyển đổi hệ thống cảnh giới & chuẩn hóa thực lực : services/worldRealmMigrationService.ts`
    );

    return {
        updatedKb: newKb,
        majorRealmsRaw,
        minorRealmsRaw,
        lowestRealm,
        displacedNpcNames: Array.from(displacedNpcNamesSet),
        normalizedRemainingCount: remainingNpcs.length,
        modelUsed: finalModelUsed,
    };
}
