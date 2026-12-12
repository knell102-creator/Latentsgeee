import {
  KnowledgeBase,
  NPC,
  RealmBaseStatDefinition,
  WorldSettings,
} from '../types';
import {
  DEFAULT_MORTAL_STATS,
  DEFAULT_TIERED_STATS,
  SUB_REALM_NAMES,
  VIETNAMESE,
} from '../constants';
import * as GameTemplates from '../templates';
import { RealmParserService } from './RealmParserService';
import { parseRealmString } from '../utils/realmParser';
import { getEffectiveRealmSystem, realmManager } from './realmManager';
import {
  calculateEffectiveStats,
  calculateRealmBaseStats,
} from '../utils/statsCalculationUtils';
import { ensureValidOrLowestRealm, parseRealm } from '../utils/realmUtils';
import { normalizeNpcRealmsApi } from './normalizeRealmService';
import { getApiSettings, getCurrentlyUsedApiKeyByCategory } from './apiService';
import { getModelChainForTask } from '../utils/modelFallback';

export interface BmsCultivationApplyConfig {
  isCultivationEnabled: boolean;
  majorRealmsRaw: string;
  minorRealmsRaw: string;
  mcRealm: string;
}

export interface BmsCultivationSyncResult {
  updatedKb: KnowledgeBase;
  updatedWorldConfig: WorldSettings;
  finalMcRealm: string;
  updatedNpcCount: number;
  usedAiNormalization: boolean;
}

const DEFAULT_CULTIVATION_MAJORS =
  'Phàm Nhân - Luyện Khí - Trúc Cơ - Kim Đan - Nguyên Anh - Hóa Thần';
const DEFAULT_CULTIVATION_MINORS = 'Sơ Kỳ - Trung Kỳ - Hậu Kỳ - Đỉnh Phong';

function isLivingNpc(npc: any): boolean {
  if (!npc) return false;
  if (npc.isDead) return false;
  if (npc.stats && typeof npc.stats.thoNguyen === 'number' && npc.stats.thoNguyen < 1) {
    return false;
  }
  return true;
}

function getApiLogMeta() {
  const settings = getApiSettings();
  const sourceLabel =
    settings.apiKeySource === 'system'
      ? 'Key Hệ Thống'
      : settings.apiKeySource === 'proxy'
      ? 'Proxy API'
      : 'Key Cá Nhân';

  let keyOrderLabel = sourceLabel;
  if (settings.apiKeySource === 'user') {
    const activeKey = getCurrentlyUsedApiKeyByCategory('combat') || '';
    const keys = (settings.userApiKeys || []).filter((k) => k && k.trim() !== '');
    const idx = keys.indexOf(activeKey);
    keyOrderLabel = idx !== -1 ? `API Key #${idx + 1}` : 'Key Cá Nhân';
  }
  const modelLabel = getModelChainForTask('combat', settings)[0] || 'combat';
  return { sourceLabel, keyOrderLabel, modelLabel };
}

function applyMortalStatsToNpc(npc: any) {
  npc.realm = VIETNAMESE.mortalRealmName;
  if (!npc.stats) {
    npc.stats = {};
  }
  npc.stats.baseMaxSinhLuc = DEFAULT_MORTAL_STATS.baseMaxSinhLuc;
  npc.stats.maxSinhLuc =
    DEFAULT_MORTAL_STATS.baseMaxSinhLuc + (npc.stats.permanentSinhLucBonus || 0);
  npc.stats.sinhLuc = npc.stats.maxSinhLuc;
  npc.stats.baseSucTanCong = DEFAULT_MORTAL_STATS.baseSucTanCong;
  npc.stats.sucTanCong = DEFAULT_MORTAL_STATS.baseSucTanCong;
  npc.stats.baseMaxLinhLuc = DEFAULT_MORTAL_STATS.baseMaxLinhLuc;
  npc.stats.maxLinhLuc = DEFAULT_MORTAL_STATS.baseMaxLinhLuc;
  npc.stats.linhLuc = npc.stats.maxLinhLuc;
  npc.stats.maxThoNguyen = DEFAULT_MORTAL_STATS.maxThoNguyen;
  npc.stats.thoNguyen = Math.min(
    typeof npc.stats.thoNguyen === 'number' && npc.stats.thoNguyen >= 1
      ? npc.stats.thoNguyen
      : DEFAULT_MORTAL_STATS.thoNguyen,
    DEFAULT_MORTAL_STATS.maxThoNguyen
  );
  npc.stats.baseMaxKinhNghiem = DEFAULT_MORTAL_STATS.baseMaxKinhNghiem;
  npc.stats.maxKinhNghiem = DEFAULT_MORTAL_STATS.baseMaxKinhNghiem;
  npc.stats.kinhNghiem = 0;
}

function applyCultivationStatsToNpc(
  npc: any,
  realmName: string,
  majorRealms: string[],
  minorRealms: string[],
  currentRealmBaseStats: Record<string, RealmBaseStatDefinition>
) {
  const realmSystem = { majorRealms, minorRealms };
  const npcBase = calculateRealmBaseStats(
    realmName,
    majorRealms,
    currentRealmBaseStats,
    minorRealms
  );
  const parsed = parseRealm(realmName, realmSystem);
  const expectedThoNguyen =
    parsed.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsed.majorIndex);

  if (!npc.stats) {
    npc.stats = {};
  }
  npc.stats.baseMaxSinhLuc = npcBase.baseMaxSinhLuc;
  npc.stats.maxSinhLuc =
    npcBase.baseMaxSinhLuc + (npc.stats.permanentSinhLucBonus || 0);
  npc.stats.sinhLuc = npc.stats.maxSinhLuc;
  npc.stats.baseSucTanCong = npcBase.baseSucTanCong;
  npc.stats.sucTanCong = npcBase.baseSucTanCong;
  npc.stats.baseMaxLinhLuc = npcBase.baseMaxLinhLuc;
  npc.stats.maxLinhLuc = npcBase.baseMaxLinhLuc;
  npc.stats.linhLuc = npc.stats.maxLinhLuc;
  npc.stats.maxThoNguyen = expectedThoNguyen;
  npc.stats.thoNguyen = Math.min(
    typeof npc.stats.thoNguyen === 'number' && npc.stats.thoNguyen >= 1
      ? npc.stats.thoNguyen
      : expectedThoNguyen,
    expectedThoNguyen
  );
  npc.stats.baseMaxKinhNghiem = npcBase.baseMaxKinhNghiem;
  npc.stats.maxKinhNghiem = npcBase.baseMaxKinhNghiem;
  npc.stats.kinhNghiem =
    typeof npc.stats.kinhNghiem === 'number'
      ? Math.min(npc.stats.kinhNghiem, npc.stats.maxKinhNghiem)
      : 0;
}

/**
 * Áp dụng thiết lập bật/tắt hệ thống tu luyện cho bản lưu BMS-TG vừa nhập,
 * đồng bộ đồng thời worldConfig, MC (playerStats) và toàn bộ NPC hiện có.
 */
export async function applyCultivationConfigToImportedSave(
  kb: KnowledgeBase,
  config: BmsCultivationApplyConfig,
  onProgress?: (msg: string) => void
): Promise<BmsCultivationSyncResult> {
  const newKb: KnowledgeBase = JSON.parse(JSON.stringify(kb));
  const previousDefaultRealm = newKb.worldConfig?.canhGioiKhoiDau || '';

  const collectUniqueNpcs = (): NPC[] => {
    const map = new Map<string, NPC>();
    const lists = [
      newKb.discoveredNPCs,
      newKb.wives,
      newKb.slaves,
      newKb.prisoners,
      newKb.companions,
    ];
    lists.forEach((list) => {
      if (!Array.isArray(list)) return;
      list.forEach((npc) => {
        if (npc && npc.id && !map.has(npc.id)) {
          map.set(npc.id, npc);
        }
      });
    });
    return Array.from(map.values());
  };

  if (!config.isCultivationEnabled) {
    onProgress?.('Đang chuyển đổi bản lưu về chế độ không có hệ thống tu luyện...');

    const updatedWorldConfig: WorldSettings = {
      ...(newKb.worldConfig || ({} as WorldSettings)),
      isCultivationEnabled: false,
      Tutienhiep: 0,
      raceCultivationSystems: [],
      yeuThuRealmSystem: '',
      canhGioiKhoiDau: '',
      cultivationSystem: {
        majorRealmsRaw: newKb.worldConfig?.cultivationSystem?.majorRealmsRaw || '',
        minorRealmsRaw: newKb.worldConfig?.cultivationSystem?.minorRealmsRaw || '',
        parsedMajors: [],
        parsedMinors: [],
        isReady: false,
      },
      daiCanhGioi: [],
      tieuCanhGioi: [],
    };

    newKb.worldConfig = updatedWorldConfig;
    newKb.Tutienhiep = 0;
    newKb.realmProgressionList = [];
    newKb.minorRealmProgressionList = [];
    newKb.currentRealmBaseStats = {};
    newKb.worldRealmBase = VIETNAMESE.mortalRealmName;

    if (newKb.playerStats) {
      newKb.playerStats.realm = VIETNAMESE.mortalRealmName;
      newKb.playerStats.Tutienhiep = 0;
      newKb.playerStats.hieuUngBinhCanh = false;
      newKb.playerStats.baseMaxSinhLuc = DEFAULT_MORTAL_STATS.baseMaxSinhLuc;
      newKb.playerStats.maxSinhLuc =
        DEFAULT_MORTAL_STATS.baseMaxSinhLuc +
        (newKb.playerStats.permanentSinhLucBonus || 0);
      newKb.playerStats.sinhLuc = newKb.playerStats.maxSinhLuc;
      newKb.playerStats.baseMaxLinhLuc = DEFAULT_MORTAL_STATS.baseMaxLinhLuc;
      newKb.playerStats.maxLinhLuc = DEFAULT_MORTAL_STATS.baseMaxLinhLuc;
      newKb.playerStats.linhLuc = DEFAULT_MORTAL_STATS.baseMaxLinhLuc;
      newKb.playerStats.baseSucTanCong = DEFAULT_MORTAL_STATS.baseSucTanCong;
      newKb.playerStats.sucTanCong = DEFAULT_MORTAL_STATS.baseSucTanCong;
      newKb.playerStats.baseMaxKinhNghiem = DEFAULT_MORTAL_STATS.baseMaxKinhNghiem;
      newKb.playerStats.maxKinhNghiem = DEFAULT_MORTAL_STATS.baseMaxKinhNghiem;
      newKb.playerStats.kinhNghiem = 0;
      newKb.playerStats.maxThoNguyen = DEFAULT_MORTAL_STATS.maxThoNguyen;
      newKb.playerStats.thoNguyen = Math.min(
        typeof newKb.playerStats.thoNguyen === 'number' && newKb.playerStats.thoNguyen >= 1
          ? newKb.playerStats.thoNguyen
          : DEFAULT_MORTAL_STATS.thoNguyen,
        DEFAULT_MORTAL_STATS.maxThoNguyen
      );
      newKb.playerStats = calculateEffectiveStats(
        newKb.playerStats,
        newKb.equippedItems,
        newKb.inventory
      );
    }

    if (Array.isArray(newKb.playerSkills)) {
      newKb.playerSkills = newKb.playerSkills.map((sk) => ({
        ...sk,
        skillType: GameTemplates.SkillType.KHAC,
      }));
    }

    let updatedNpcCount = 0;
    const syncMortalList = (list: any[] | undefined) => {
      if (!Array.isArray(list)) return;
      list.forEach((npc) => {
        if (!npc) return;
        applyMortalStatsToNpc(npc);
        updatedNpcCount++;
      });
    };

    syncMortalList(newKb.discoveredNPCs);
    syncMortalList(newKb.wives);
    syncMortalList(newKb.slaves);
    syncMortalList(newKb.prisoners);
    syncMortalList(newKb.companions);

    return {
      updatedKb: newKb,
      updatedWorldConfig,
      finalMcRealm: VIETNAMESE.mortalRealmName,
      updatedNpcCount,
      usedAiNormalization: false,
    };
  }

  // Nhánh BẬT hệ thống tu luyện
  const majorRealmsRaw = (config.majorRealmsRaw || DEFAULT_CULTIVATION_MAJORS).trim();
  const minorRealmsRaw = (config.minorRealmsRaw || DEFAULT_CULTIVATION_MINORS).trim();

  let majorRealms = RealmParserService.parseMajorRealms(majorRealmsRaw);
  if (majorRealms.length === 0) {
    majorRealms = RealmParserService.parseMajorRealms(DEFAULT_CULTIVATION_MAJORS);
  }

  let minorRealms = parseRealmString(minorRealmsRaw);
  if (minorRealms.length === 0) {
    minorRealms = RealmParserService.parseMinorRealms(minorRealmsRaw);
  }
  if (minorRealms.length === 0) {
    minorRealms = [...SUB_REALM_NAMES];
  }

  const newBaseStatsMap: Record<string, RealmBaseStatDefinition> = {};
  majorRealms.forEach((realmName, index) => {
    const tier = DEFAULT_TIERED_STATS[Math.min(index, DEFAULT_TIERED_STATS.length - 1)];
    newBaseStatsMap[realmName] = { ...tier };
  });

  newKb.realmProgressionList = majorRealms;
  newKb.minorRealmProgressionList = minorRealms;
  newKb.currentRealmBaseStats = newBaseStatsMap;

  const lowestRealm = `${majorRealms[0]} ${minorRealms[0]}`;
  newKb.worldRealmBase = lowestRealm;

  const isTutien =
    newKb.worldConfig?.genre === 'Tu Tiên (Mặc định)' ||
    majorRealms.some((m) => m.includes('Luyện Khí') || m.includes('Kim Đan'));

  const playerRace = (newKb.worldConfig?.playerRace || 'Nhân Tộc').trim() || 'Nhân Tộc';
  const existingRaceSystems = newKb.worldConfig?.raceCultivationSystems || [];

  const validRealms = new Set<string>();
  majorRealms.forEach((maj) => {
    validRealms.add(maj);
    minorRealms.forEach((min) => validRealms.add(`${maj} ${min}`));
  });

  const requestedMcRealm = (config.mcRealm || '').trim();
  const finalMcRealm =
    requestedMcRealm &&
    requestedMcRealm !== VIETNAMESE.mortalRealmName &&
    (validRealms.has(requestedMcRealm) ||
      majorRealms.some((m) => requestedMcRealm.startsWith(m)))
      ? requestedMcRealm
      : lowestRealm;

  const updatedWorldConfig: WorldSettings = {
    ...(newKb.worldConfig || ({} as WorldSettings)),
    isCultivationEnabled: true,
    Tutienhiep: isTutien ? 1 : 0,
    canhGioiKhoiDau: finalMcRealm,
    cultivationSystem: {
      majorRealmsRaw,
      minorRealmsRaw,
      parsedMajors: majorRealms.map((name) => ({
        name,
        levels: minorRealms.length,
      })),
      parsedMinors: minorRealms,
      isReady: true,
    },
    daiCanhGioi: majorRealms,
    tieuCanhGioi: minorRealms,
    raceCultivationSystems: [
      {
        id: 'race-bms-human',
        raceName: playerRace,
        realmSystem: majorRealmsRaw,
      },
      ...existingRaceSystems.filter(
        (s) => s.raceName !== playerRace && s.realmSystem !== VIETNAMESE.noCultivationSystem
      ),
    ],
    yeuThuRealmSystem: majorRealmsRaw,
  };

  newKb.worldConfig = updatedWorldConfig;
  newKb.Tutienhiep = updatedWorldConfig.Tutienhiep ?? 0;

  // Đồng bộ chỉ số MC theo cảnh giới đã chọn
  if (newKb.playerStats) {
    const mcBase = calculateRealmBaseStats(
      finalMcRealm,
      majorRealms,
      newBaseStatsMap,
      minorRealms
    );
    const parsedMc = parseRealm(finalMcRealm, { majorRealms, minorRealms });
    const expectedMcThoNguyen =
      parsedMc.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsedMc.majorIndex);

    newKb.playerStats.realm = finalMcRealm;
    newKb.playerStats.Tutienhiep = updatedWorldConfig.Tutienhiep ?? 0;
    newKb.playerStats.hieuUngBinhCanh = false;
    newKb.playerStats.baseMaxSinhLuc = mcBase.baseMaxSinhLuc;
    newKb.playerStats.maxSinhLuc =
      mcBase.baseMaxSinhLuc + (newKb.playerStats.permanentSinhLucBonus || 0);
    newKb.playerStats.sinhLuc = newKb.playerStats.maxSinhLuc;
    newKb.playerStats.baseMaxLinhLuc = mcBase.baseMaxLinhLuc;
    newKb.playerStats.maxLinhLuc = mcBase.baseMaxLinhLuc;
    newKb.playerStats.linhLuc = mcBase.baseMaxLinhLuc;
    newKb.playerStats.baseSucTanCong = mcBase.baseSucTanCong;
    newKb.playerStats.sucTanCong = mcBase.baseSucTanCong;
    newKb.playerStats.baseMaxKinhNghiem = mcBase.baseMaxKinhNghiem;
    newKb.playerStats.maxKinhNghiem = mcBase.baseMaxKinhNghiem;
    newKb.playerStats.kinhNghiem = Math.min(
      newKb.playerStats.kinhNghiem || 0,
      newKb.playerStats.maxKinhNghiem
    );
    newKb.playerStats.maxThoNguyen = expectedMcThoNguyen;
    newKb.playerStats.thoNguyen = Math.min(
      typeof newKb.playerStats.thoNguyen === 'number' && newKb.playerStats.thoNguyen >= 1
        ? newKb.playerStats.thoNguyen
        : expectedMcThoNguyen,
      expectedMcThoNguyen
    );

    newKb.playerStats = calculateEffectiveStats(
      newKb.playerStats,
      newKb.equippedItems,
      newKb.inventory
    );
  }

  if (Array.isArray(newKb.playerSkills)) {
    newKb.playerSkills = newKb.playerSkills.map((sk) => ({
      ...sk,
      skillType:
        sk.skillType === GameTemplates.SkillType.KHAC
          ? GameTemplates.SkillType.LINH_KI
          : sk.skillType,
    }));
  }

  // Đồng bộ toàn bộ NPC hiện có sang hệ thống cảnh giới mới
  const uniqueNpcs = collectUniqueNpcs();
  const npcsNeedingAi: NPC[] = [];
  const effectiveSystem = getEffectiveRealmSystem(newKb);
  const effectiveValidRealms = new Set<string>();
  effectiveSystem.majorRealms.forEach((maj) => {
    effectiveValidRealms.add(maj);
    effectiveSystem.minorRealms.forEach((min) =>
      effectiveValidRealms.add(`${maj} ${min}`)
    );
  });

  const placeholderRealms = new Set(
    [
      '',
      VIETNAMESE.mortalRealmName,
      'Không rõ',
      'Chưa rõ',
      previousDefaultRealm,
    ]
      .filter((v): v is string => typeof v === 'string')
      .map((v) => v.trim().toLowerCase())
  );

  uniqueNpcs.forEach((npc) => {
    if (!isLivingNpc(npc)) return;
    const rawRealm = (npc.realm || '').trim();
    if (effectiveValidRealms.has(rawRealm)) return;

    if (placeholderRealms.has(rawRealm.toLowerCase())) {
      npc.realm = lowestRealm;
      return;
    }

    const repaired = ensureValidOrLowestRealm(rawRealm, newKb);
    if (effectiveValidRealms.has(repaired)) {
      npc.realm = repaired;
      return;
    }

    npcsNeedingAi.push(npc);
  });

  let usedAiNormalization = false;
  if (npcsNeedingAi.length > 0) {
    const startTime = Date.now();
    const apiMeta = getApiLogMeta();
    onProgress?.(
      `[${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel} | ${apiMeta.modelLabel}] Đang chuẩn hóa cảnh giới cho ${npcsNeedingAi.length} NPC theo hệ thống mới...`
    );

    try {
      const normRes = await normalizeNpcRealmsApi(newKb, npcsNeedingAi);
      const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(
        `[API CALL INFO] Nguồn: ${apiMeta.sourceLabel} | ${apiMeta.keyOrderLabel} : ${
          normRes.modelUsed || apiMeta.modelLabel
        } : ${elapsedSec}s : Chuẩn hóa cảnh giới NPC sau khi nhập BMS-TG : services/bmsCultivationSyncService.ts`
      );
      usedAiNormalization = true;

      if (normRes.results && normRes.results.length > 0) {
        const applyNormalized = (list: any[] | undefined) => {
          if (!Array.isArray(list)) return;
          list.forEach((npc) => {
            if (!npc || !isLivingNpc(npc)) return;
            const match = normRes.results.find(
              (r) =>
                (r.id && npc.id && r.id.trim() === npc.id.trim()) ||
                (npc.name && r.id && r.id.trim().toLowerCase() === npc.name.trim().toLowerCase())
            );
            if (match?.newRealm) {
              const sanitized = ensureValidOrLowestRealm(match.newRealm, newKb);
              npc.realm = effectiveValidRealms.has(sanitized)
                ? sanitized
                : lowestRealm;
            }
          });
        };
        applyNormalized(newKb.discoveredNPCs);
        applyNormalized(newKb.wives);
        applyNormalized(newKb.slaves);
        applyNormalized(newKb.prisoners);
        applyNormalized(newKb.companions);
      }
    } catch (error) {
      console.warn(
        '[BMS Cultivation Sync] Không thể chuẩn hóa cảnh giới NPC bằng AI, dùng cảnh giới khởi đầu làm fallback:',
        error
      );
    }
  }

  let updatedNpcCount = 0;
  const finalizeNpcList = (list: any[] | undefined) => {
    if (!Array.isArray(list)) return;
    list.forEach((npc) => {
      if (!isLivingNpc(npc)) return;
      const targetRealm = effectiveValidRealms.has((npc.realm || '').trim())
        ? npc.realm.trim()
        : lowestRealm;
      npc.realm = targetRealm;
      applyCultivationStatsToNpc(
        npc,
        targetRealm,
        majorRealms,
        minorRealms,
        newBaseStatsMap
      );
      updatedNpcCount++;
    });
  };

  finalizeNpcList(newKb.discoveredNPCs);
  finalizeNpcList(newKb.wives);
  finalizeNpcList(newKb.slaves);
  finalizeNpcList(newKb.prisoners);
  finalizeNpcList(newKb.companions);

  return {
    updatedKb: newKb,
    updatedWorldConfig,
    finalMcRealm,
    updatedNpcCount,
    usedAiNormalization,
  };
}
