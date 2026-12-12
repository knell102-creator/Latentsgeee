import { KnowledgeBase, RealmBaseStatDefinition } from '../types';
import { DEFAULT_TIERED_STATS, SUB_REALM_NAMES } from '../constants';
import { RealmParserService } from '../services/RealmParserService';
import { parseRealmString } from './realmParser';
import { getEffectiveRealmSystem, realmManager } from '../services/realmManager';
import { calculateRealmBaseStats } from './statsCalculationUtils';
import { parseRealm } from './realmUtils';
import { repairRealmToWhitelist } from './realmFormatHelper';

export interface CultivationEditQuotaInfo {
    currentTurn: number;
    earnedChances: number;
    usedCount: number;
    availableChances: number;
    nextMilestoneTurn: number;
    turnsRemainingForNext: number;
    progressToNextPercent: number;
}

export interface ManualCultivationEditResult {
    updatedKb: KnowledgeBase;
    majorRealms: string[];
    minorRealms: string[];
    lowestRealm: string;
    adjustedNpcCount: number;
    mcAdjusted: boolean;
}

/**
 * Tính số cơ hội thiết lập/chỉnh sửa hệ thống tu luyện: mỗi 100 lượt được 1 cơ hội.
 */
export function getCultivationEditQuota(kb: KnowledgeBase): CultivationEditQuotaInfo {
    const currentTurn = Math.max(0, kb?.playerStats?.turn || 0);
    const earnedChances = Math.floor(currentTurn / 100);
    const usedCount = Math.max(0, kb?.cultivationSystemEditCount || 0);
    const availableChances = Math.max(0, earnedChances - usedCount);
    const nextMilestoneTurn = (earnedChances + 1) * 100;
    const turnsRemainingForNext = Math.max(0, nextMilestoneTurn - currentTurn);
    const progressToNextPercent = currentTurn % 100;

    return {
        currentTurn,
        earnedChances,
        usedCount,
        availableChances,
        nextMilestoneTurn,
        turnsRemainingForNext,
        progressToNextPercent,
    };
}

function syncEntityStatsWithRealm(
    entity: any,
    realmName: string,
    majorRealms: string[],
    minorRealms: string[],
    baseStatsMap: Record<string, RealmBaseStatDefinition>
) {
    if (!entity) return;
    if (entity.isDead) return;
    if (entity.stats && typeof entity.stats.thoNguyen === 'number' && entity.stats.thoNguyen < 1) return;

    const baseStats = calculateRealmBaseStats(realmName, majorRealms, baseStatsMap, minorRealms);
    const parsed = parseRealm(realmName, { majorRealms, minorRealms });
    const expectedThoNguyen = parsed.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsed.majorIndex);

    if (!entity.stats) {
        entity.stats = {};
    }
    entity.stats.baseMaxSinhLuc = baseStats.baseMaxSinhLuc;
    entity.stats.maxSinhLuc = baseStats.baseMaxSinhLuc + (entity.stats.permanentSinhLucBonus || 0);
    entity.stats.sinhLuc = Math.min(
        typeof entity.stats.sinhLuc === 'number' ? entity.stats.sinhLuc : entity.stats.maxSinhLuc,
        entity.stats.maxSinhLuc
    );
    entity.stats.baseSucTanCong = baseStats.baseSucTanCong;
    entity.stats.sucTanCong = baseStats.baseSucTanCong;
    entity.stats.baseMaxLinhLuc = baseStats.baseMaxLinhLuc;
    entity.stats.maxLinhLuc = baseStats.baseMaxLinhLuc;
    entity.stats.linhLuc = Math.min(
        typeof entity.stats.linhLuc === 'number' ? entity.stats.linhLuc : entity.stats.maxLinhLuc,
        entity.stats.maxLinhLuc
    );
    entity.stats.maxThoNguyen = expectedThoNguyen;
    entity.stats.thoNguyen = Math.min(
        typeof entity.stats.thoNguyen === 'number' && entity.stats.thoNguyen >= 1
            ? entity.stats.thoNguyen
            : expectedThoNguyen,
        expectedThoNguyen
    );
    entity.stats.baseMaxKinhNghiem = baseStats.baseMaxKinhNghiem;
    entity.stats.maxKinhNghiem = baseStats.baseMaxKinhNghiem;
    entity.stats.kinhNghiem = Math.min(entity.stats.kinhNghiem || 0, entity.stats.maxKinhNghiem);
}

/**
 * Áp dụng hệ thống tu luyện do người chơi chỉnh sửa hoặc mở rộng vào KnowledgeBase,
 * đồng thời giữ nguyên các cảnh giới còn hợp lệ, tự động nắn chỉnh các cảnh giới bị ảnh hưởng,
 * đồng bộ chỉ số cơ học và tiêu hao 1 cơ hội chỉnh sửa.
 */
export function applyManualCultivationSystemEdit(
    kb: KnowledgeBase,
    majorRealmsRawInput: string,
    minorRealmsRawInput: string
): ManualCultivationEditResult {
    const majorRealmsRaw = majorRealmsRawInput.trim();
    const minorRealmsRaw = minorRealmsRawInput.trim();

    const parsedMajors = RealmParserService.parseMajorRealms(majorRealmsRaw);
    if (parsedMajors.length === 0) {
        throw new Error('Danh sách Đại Cảnh Giới không được để trống.');
    }

    let parsedMinors = parseRealmString(minorRealmsRaw);
    if (parsedMinors.length === 0) {
        parsedMinors = RealmParserService.parseMinorRealms(minorRealmsRaw);
    }
    if (parsedMinors.length === 0) {
        parsedMinors = [...SUB_REALM_NAMES];
    }

    const newBaseStatsMap: Record<string, RealmBaseStatDefinition> = {};
    parsedMajors.forEach((realmName, index) => {
        const tier = DEFAULT_TIERED_STATS[Math.min(index, DEFAULT_TIERED_STATS.length - 1)];
        newBaseStatsMap[realmName] = {
            ...tier,
            expBase: tier.hpBase,
            expInc: tier.hpInc,
        };
    });

    const newKb: KnowledgeBase = {
        ...kb,
        playerStats: kb.playerStats ? { ...kb.playerStats } : kb.playerStats,
        discoveredNPCs: (kb.discoveredNPCs || []).map((n) => ({ ...n, stats: n.stats ? { ...n.stats } : undefined })),
        wives: (kb.wives || []).map((w) => ({ ...w, stats: w.stats ? { ...w.stats } : undefined })),
        slaves: (kb.slaves || []).map((s) => ({ ...s, stats: s.stats ? { ...s.stats } : undefined })),
        prisoners: (kb.prisoners || []).map((p) => ({ ...p, stats: p.stats ? { ...p.stats } : undefined })),
        companions: (kb.companions || []).map((c) => ({ ...c, stats: c.stats ? { ...c.stats } : undefined })),
        inventory: (kb.inventory || []).map((item) => ({ ...item })),
        realmProgressionList: parsedMajors,
        minorRealmProgressionList: parsedMinors,
        currentRealmBaseStats: newBaseStatsMap,
        cultivationSystemEditCount: (kb.cultivationSystemEditCount || 0) + 1,
        lastCultivationSystemEditTurn: kb.playerStats?.turn || 0,
    };

    const lowestRealm = realmManager.getBaseRealm(newKb);
    const updatedBase = repairRealmToWhitelist(kb.worldRealmBase || '', newKb, true) || lowestRealm;
    newKb.worldRealmBase = updatedBase;

    const normalizedMinorRaw = parsedMinors.join(' - ');
    const normalizedMajorRaw = parsedMajors.join(' - ');

    if (newKb.worldConfig) {
        const playerRace = (newKb.worldConfig.playerRace || 'Nhân Tộc').trim() || 'Nhân Tộc';
        const existingRaceSystems = newKb.worldConfig.raceCultivationSystems || [];
        newKb.worldConfig = {
            ...newKb.worldConfig,
            isCultivationEnabled: true,
            canhGioiKhoiDau: lowestRealm,
            cultivationSystem: {
                majorRealmsRaw: normalizedMajorRaw,
                minorRealmsRaw: normalizedMinorRaw,
                parsedMajors: parsedMajors.map((name) => ({ name, levels: 1, description: '' })),
                parsedMinors,
                isReady: true,
            },
            raceCultivationSystems: [
                {
                    id: `custom-${Date.now()}`,
                    raceName: playerRace,
                    realmSystem: normalizedMajorRaw,
                },
                ...existingRaceSystems.filter((s) => s.raceName !== playerRace),
            ],
        };
    }

    // Đồng bộ MC
    let mcAdjusted = false;
    if (
        newKb.playerStats &&
        !newKb.playerStats.isDead &&
        (newKb.playerStats.thoNguyen === undefined || newKb.playerStats.thoNguyen >= 1)
    ) {
        const oldMcRealm = newKb.playerStats.realm || lowestRealm;
        const resolvedMcRealm = repairRealmToWhitelist(oldMcRealm, newKb, true) || lowestRealm;
        if (resolvedMcRealm !== oldMcRealm) {
            mcAdjusted = true;
            newKb.playerStats.hieuUngBinhCanh = false;
        }
        newKb.playerStats.realm = resolvedMcRealm;

        const mcBase = calculateRealmBaseStats(resolvedMcRealm, parsedMajors, newBaseStatsMap, parsedMinors);
        const parsedMc = parseRealm(resolvedMcRealm, { majorRealms: parsedMajors, minorRealms: parsedMinors });
        const expectedMcThoNguyen = parsedMc.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsedMc.majorIndex);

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
        newKb.playerStats.baseMaxKinhNghiem = mcBase.baseMaxKinhNghiem;
        newKb.playerStats.maxKinhNghiem = mcBase.baseMaxKinhNghiem;
        newKb.playerStats.kinhNghiem = Math.min(
            newKb.playerStats.kinhNghiem || 0,
            newKb.playerStats.maxKinhNghiem
        );
    }

    // Đồng bộ toàn bộ NPC còn sống
    const adjustedNpcIds = new Set<string>();
    const syncList = (list: any[] | undefined) => {
        if (!list) return;
        for (const npc of list) {
            if (!npc || npc.isDead) continue;
            if (npc.stats && typeof npc.stats.thoNguyen === 'number' && npc.stats.thoNguyen < 1) continue;
            const oldRealm = npc.realm || lowestRealm;
            const resolvedRealm = repairRealmToWhitelist(oldRealm, newKb, true) || lowestRealm;
            if (resolvedRealm !== oldRealm && npc.id) {
                adjustedNpcIds.add(npc.id);
            }
            npc.realm = resolvedRealm;
            syncEntityStatsWithRealm(npc, resolvedRealm, parsedMajors, parsedMinors, newBaseStatsMap);
        }
    };

    syncList(newKb.discoveredNPCs);
    syncList(newKb.wives);
    syncList(newKb.slaves);
    syncList(newKb.prisoners);
    syncList(newKb.companions);

    // Đồng bộ cảnh giới vật phẩm trong túi đồ nếu có
    for (const item of newKb.inventory) {
        if (item.itemRealm) {
            item.itemRealm = repairRealmToWhitelist(item.itemRealm, newKb, true) || lowestRealm;
        }
    }

    const effectiveAfter = getEffectiveRealmSystem(newKb);

    return {
        updatedKb: newKb,
        majorRealms: effectiveAfter.majorRealms,
        minorRealms: effectiveAfter.minorRealms,
        lowestRealm,
        adjustedNpcCount: adjustedNpcIds.size,
        mcAdjusted,
    };
}
