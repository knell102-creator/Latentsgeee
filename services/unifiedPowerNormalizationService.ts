import * as GameTemplates from '../templates';
import { DEFAULT_TIERED_STATS } from '../constants';
import { Item, KnowledgeBase, NPC, OfflineCombatSkill } from '../types';
import { callGeminiAPI } from './apiService';
import { getEffectiveRealmSystem } from './realmManager';
import { normalizeNpcRealmsApi, buildRealmNormalizationGuideXml } from './normalizeRealmService';
import { normalizeNonEquipmentItemsApi } from './itemCombatNormalizationService';
import { parseXmlRealmNormalization } from '../utils/xmlDataParser';
import { calculateRealmBaseStats } from '../utils/statsCalculationUtils';
import { parseRealm, ensureValidOrLowestRealm } from '../utils/realmUtils';
import { repairRealmToWhitelist } from '../utils/realmFormatHelper';
import {
    calculateItemSkillStatsByRealm,
    computeDefaultItemMaxUses,
    fallbackMatchCombatSkillForItem,
    formatItemCombatEffectSummary,
    resolveItemCombatSkill,
    scanUnnormalizedNonEquipItems
} from '../utils/itemCombatScalingUtils';

export interface UnifiedNormalizationApiResult {
    npcResults: { id: string; newRealm: string }[];
    itemBindings: Record<string, GameTemplates.ItemCombatSkillBinding>;
    modelUsed: string;
    executionTimeMs: number;
}

interface ParsedItemXmlRow {
    id: string;
    coreSkillName: string;
    aiEffectSummary: string;
    suggestedMaxUses?: number;
}

function parseCombinedItemXml(text: string): ParsedItemXmlRow[] {
    const rows: ParsedItemXmlRow[] = [];
    const blockRegex = /<vat_pham>([\s\S]*?)<\/vat_pham>/gi;
    let match: RegExpExecArray | null;

    while ((match = blockRegex.exec(text)) !== null) {
        const block = match[1];
        const idMatch = /<id>([\s\S]*?)<\/id>/i.exec(block);
        const skillMatch = /<ten_ky_nang>([\s\S]*?)<\/ten_ky_nang>/i.exec(block);
        const descMatch = /<mo_ta_tac_dung>([\s\S]*?)<\/mo_ta_tac_dung>/i.exec(block);
        const usesMatch = /<so_lan_dung>([\s\S]*?)<\/so_lan_dung>/i.exec(block);

        if (idMatch && skillMatch) {
            const parsedUses = usesMatch ? parseInt(usesMatch[1].trim(), 10) : NaN;
            rows.push({
                id: idMatch[1].trim(),
                coreSkillName: skillMatch[1].trim(),
                aiEffectSummary: descMatch ? descMatch[1].trim() : '',
                suggestedMaxUses: Number.isFinite(parsedUses)
                    ? Math.min(5, Math.max(1, parsedUses))
                    : undefined
            });
        }
    }
    return rows;
}

function matchBestCombatSkillOrFallback(rawSkillName: string, item: Item): OfflineCombatSkill {
    const exact = resolveItemCombatSkill(rawSkillName);
    if (exact) return exact;

    const cleanRaw = rawSkillName.toLowerCase().replace(/^combat\s+/i, '').trim();
    if (cleanRaw) {
        const fuzzy = GameTemplates.COMBAT_MODE_SKILLS.find((skill) => {
            const cleanTarget = skill.name.toLowerCase().replace(/^combat\s+/i, '').trim();
            return cleanTarget.includes(cleanRaw) || cleanRaw.includes(cleanTarget);
        });
        if (fuzzy) return fuzzy;
    }
    return fallbackMatchCombatSkillForItem(item);
}

/**
 * Gộp chuẩn hóa cảnh giới NPC và chuẩn hóa kỹ năng chiến đấu vật phẩm thành 1 lần gọi API duy nhất khi cả 2 cùng cần AI.
 */
export async function runUnifiedPowerNormalizationApi(
    kb: KnowledgeBase,
    wrongNpcs: NPC[],
    itemsToNormalize: Item[]
): Promise<UnifiedNormalizationApiResult> {
    const hasNpcs = Array.isArray(wrongNpcs) && wrongNpcs.length > 0;
    const hasItems = Array.isArray(itemsToNormalize) && itemsToNormalize.length > 0;

    if (!hasNpcs && !hasItems) {
        return { npcResults: [], itemBindings: {}, modelUsed: '', executionTimeMs: 0 };
    }

    if (hasNpcs && !hasItems) {
        const res = await normalizeNpcRealmsApi(kb, wrongNpcs);
        return {
            npcResults: res.results,
            itemBindings: {},
            modelUsed: res.modelUsed,
            executionTimeMs: res.executionTimeMs
        };
    }

    if (!hasNpcs && hasItems) {
        const res = await normalizeNonEquipmentItemsApi(kb, itemsToNormalize);
        return {
            npcResults: [],
            itemBindings: res.updatedBindings,
            modelUsed: res.modelUsed,
            executionTimeMs: res.executionTimeMs
        };
    }

    // Nhóm vật phẩm trùng tên/loại/mô tả để tối ưu token
    const groupMap = new Map<string, Item[]>();
    for (const item of itemsToNormalize) {
        if (!item || item.category === GameTemplates.ItemCategory.EQUIPMENT) continue;
        const groupKey = `${item.name.trim().toLowerCase()}|${item.category}|${(item.description || '').trim().toLowerCase()}`;
        const existing = groupMap.get(groupKey);
        if (existing) existing.push(item);
        else groupMap.set(groupKey, [item]);
    }

    if (groupMap.size === 0) {
        const res = await normalizeNpcRealmsApi(kb, wrongNpcs);
        return {
            npcResults: res.results,
            itemBindings: {},
            modelUsed: res.modelUsed,
            executionTimeMs: res.executionTimeMs
        };
    }

    const repItems = Array.from(groupMap.values()).map((g) => g[0]);
    const itemPayload = repItems.map((it) => ({
        id: it.id,
        name: it.name,
        category: it.category,
        description: it.description,
        itemRealm: it.itemRealm || kb.playerStats?.realm || 'Phàm Nhân'
    }));

    const combatSkillsReference = GameTemplates.COMBAT_MODE_SKILLS.map((cs) => ({
        name: cs.name,
        description: cs.description
    }));

    const npcListStr = wrongNpcs
        .map((n) => `- ID: ${n.id}, Tên: ${n.name}, Chủng tộc: ${n.race || 'Không rõ'}, Cảnh giới sai hiện tại: ${n.realm}`)
        .join('\n');

    const guideXml = buildRealmNormalizationGuideXml(kb);

    const prompt = `<he_thong_chuan_hoa_thuc_luc_tong_hop>
<nhiem_vu_+he_thong_chuan_hoa_thuc_luc_tong_hop>
================
Bạn là Trình điều phối Chuẩn hóa Thực lực Tổng hợp. Trong 1 lượt xử lý duy nhất này, hãy thực hiện đồng thời 2 nhiệm vụ:
1) Quy đổi và chuẩn hóa cảnh giới nhân vật về ĐÚNG NGUYÊN VĂN hệ thống cảnh giới chuẩn hiện hành.
2) Đánh giá các vật phẩm phi trang bị để ánh xạ mỗi vật phẩm với ĐÚNG MỘT kỹ năng phù hợp nhất trong COMBAT_MODE_SKILLS và đề xuất số lần dùng (1..5).
================
</nhiem_vu_+he_thong_chuan_hoa_thuc_luc_tong_hop>

${guideXml}

<danh_sach_nhan_vat_+he_thong_chuan_hoa_thuc_luc_tong_hop>
================
${npcListStr}
================
</danh_sach_nhan_vat_+he_thong_chuan_hoa_thuc_luc_tong_hop>

<danh_sach_vat_pham_+he_thong_chuan_hoa_thuc_luc_tong_hop>
================
${JSON.stringify(itemPayload, null, 2)}
================
</danh_sach_vat_pham_+he_thong_chuan_hoa_thuc_luc_tong_hop>

<danh_sach_combat_skills_+he_thong_chuan_hoa_thuc_luc_tong_hop>
================
${JSON.stringify(combatSkillsReference, null, 2)}
================
</danh_sach_combat_skills_+he_thong_chuan_hoa_thuc_luc_tong_hop>

<dinh_dang_dau_ra_+he_thong_chuan_hoa_thuc_luc_tong_hop>
================
BẮT BUỘC chỉ trả về duy nhất khối XML <ket_qua_chuan_hoa_tong_hop>...</ket_qua_chuan_hoa_tong_hop>, không bọc markdown, không giải thích thêm.

Cấu trúc XML bắt buộc:
<ket_qua_chuan_hoa_tong_hop>
  <danh_sach_nhan_vat_chuan>
    <nhan_vat>
      <id>character_id</id>
      <canh_gioi_chuan>chinh_xac_100%_theo_danh_sach_tren</canh_gioi_chuan>
    </nhan_vat>
  </danh_sach_nhan_vat_chuan>
  <danh_sach_vat_pham_chuan>
    <vat_pham>
      <id>id_vat_pham</id>
      <ten_ky_nang>ten_chinh_xac_trong_COMBAT_MODE_SKILLS</ten_ky_nang>
      <so_lan_dung>so_nguyen_tu_1_den_5</so_lan_dung>
      <mo_ta_tac_dung>1 câu tiếng Việt ngắn gọn giải thích tác dụng khi kích hoạt</mo_ta_tac_dung>
    </vat_pham>
  </danh_sach_vat_pham_chuan>
</ket_qua_chuan_hoa_tong_hop>
================
</dinh_dang_dau_ra_+he_thong_chuan_hoa_thuc_luc_tong_hop>
</he_thong_chuan_hoa_thuc_luc_tong_hop>`;

    const startTime = Date.now();
    let rawText = '';
    let modelUsed = '';

    try {
        const result = await callGeminiAPI(
            prompt,
            undefined,
            'combat',
            undefined,
            'Bạn là hệ thống chuẩn hóa thực lực tổng hợp. BẮT BUỘC chỉ trả về khối XML <ket_qua_chuan_hoa_tong_hop>...</ket_qua_chuan_hoa_tong_hop>.',
            false,
            'text/plain',
            undefined,
            undefined,
            'Chuẩn hóa gộp thực lực nhân vật & kỹ năng vật phẩm',
            undefined,
            false
        );
        rawText = result.text || '';
        modelUsed = result.modelUsed || '';
    } catch (err) {
        console.error('[UnifiedNormalization] Lỗi gọi API gộp, dùng fallback cục bộ cho vật phẩm:', err);
    }

    const executionTimeMs = Date.now() - startTime;

    const npcResults = parseXmlRealmNormalization(rawText).map((row) => ({
        ...row,
        newRealm: repairRealmToWhitelist(row.newRealm, kb, true)
    }));

    const parsedItems = parseCombinedItemXml(rawText);
    const rowByRepId = new Map<string, ParsedItemXmlRow>();
    parsedItems.forEach((row) => {
        if (row.id) rowByRepId.set(row.id.trim(), row);
    });

    const itemBindings: Record<string, GameTemplates.ItemCombatSkillBinding> = {};
    for (const group of groupMap.values()) {
        const rep = group[0];
        const aiRow = rowByRepId.get(rep.id);
        const matchedSkill = aiRow
            ? matchBestCombatSkillOrFallback(aiRow.coreSkillName, rep)
            : fallbackMatchCombatSkillForItem(rep);

        for (const item of group) {
            const metrics = calculateItemSkillStatsByRealm(item, matchedSkill, kb);
            const scaledDescription = formatItemCombatEffectSummary(item, matchedSkill, metrics);
            const aiSummary =
                aiRow?.aiEffectSummary ||
                `Kích hoạt sức mạnh của ${item.name} thi triển ${matchedSkill.name.replace(/^combat\s+/i, '')}.`;
            const maxUsesPerItem = aiRow?.suggestedMaxUses ?? computeDefaultItemMaxUses(item);

            itemBindings[item.id] = {
                coreSkillName: matchedSkill.name,
                aiEffectSummary: aiSummary,
                scaledDescription,
                scaledPower: metrics.scaledPower,
                scaledDurationSec: metrics.scaledDurationSec,
                cooldownSec: metrics.cooldownSec,
                normalizedAtRealm: metrics.resolvedRealm,
                maxUsesPerItem,
                remainingUses: maxUsesPerItem
            };
        }
    }

    return {
        npcResults,
        itemBindings,
        modelUsed,
        executionTimeMs
    };
}

export interface ExecuteUnifiedNormalizationOutcome {
    updatedKb: KnowledgeBase;
    hasChanges: boolean;
    modelUsed: string;
    executionTimeMs: number;
    fixedRealmCount: number;
    normalizedItemCount: number;
}

/**
 * Thực thi trọn vẹn luồng chuẩn hóa thống nhất:
 * 1) Tiền xử lý sửa định dạng tiểu cảnh giới sai (VD: "Tầng năm" -> "5 Tầng") ngay lập tức không tốn API.
 * 2) Chỉ gửi các NPC vẫn còn sai Đại cảnh giới + các vật phẩm chưa chuẩn hóa vào 1 lần gọi API gộp duy nhất.
 * 3) Ép đầu ra AI khớp 100% whitelist, đồng bộ chỉ số MC/NPC và gắn combatSkillBinding cho túi đồ.
 */
export async function executeUnifiedPowerNormalization(
    knowledgeBase: KnowledgeBase,
    npcsToNormalize: NPC[] = [],
    explicitItemsToNormalize?: Item[]
): Promise<ExecuteUnifiedNormalizationOutcome> {
    const newKb: KnowledgeBase = {
        ...knowledgeBase,
        inventory: (knowledgeBase.inventory || []).map((item) => ({ ...item })),
        playerStats: knowledgeBase.playerStats ? { ...knowledgeBase.playerStats } : (knowledgeBase.playerStats as any),
        discoveredNPCs: (knowledgeBase.discoveredNPCs || []).map((npc) => ({
            ...npc,
            stats: npc.stats ? { ...npc.stats } : undefined
        })),
        wives: (knowledgeBase.wives || []).map((w) => ({
            ...w,
            stats: w.stats ? { ...w.stats } : undefined
        })),
        slaves: (knowledgeBase.slaves || []).map((s) => ({
            ...s,
            stats: s.stats ? { ...s.stats } : undefined
        })),
        prisoners: (knowledgeBase.prisoners || []).map((p) => ({
            ...p,
            stats: p.stats ? { ...p.stats } : undefined
        })),
        companions: (knowledgeBase.companions || []).map((c) => ({
            ...c,
            stats: c.stats ? { ...c.stats } : undefined
        })),
        currentRealmBaseStats: knowledgeBase.currentRealmBaseStats
            ? { ...knowledgeBase.currentRealmBaseStats }
            : undefined,
        pendingRealmMigration: undefined
    };

    const realmSystem = getEffectiveRealmSystem(newKb);
    const validRealms = new Set<string>();
    realmSystem.majorRealms.forEach((major) => {
        validRealms.add(major);
        realmSystem.minorRealms.forEach((minor) => {
            validRealms.add(`${major} ${minor}`);
        });
    });

    let mechanicalUpdated = false;
    let isRealmUpdated = false;
    let fixedRealmCount = 0;

    // Làm mới currentRealmBaseStats
    if (newKb.currentRealmBaseStats && realmSystem.majorRealms) {
        realmSystem.majorRealms.forEach((realmName, index) => {
            const latestStatDef = DEFAULT_TIERED_STATS[Math.min(index, DEFAULT_TIERED_STATS.length - 1)];
            const currentStatDef = newKb.currentRealmBaseStats![realmName];
            if (
                !currentStatDef ||
                currentStatDef.hpBase !== latestStatDef.hpBase ||
                currentStatDef.expBase !== latestStatDef.hpBase
            ) {
                newKb.currentRealmBaseStats![realmName] = {
                    ...latestStatDef,
                    expBase: latestStatDef.hpBase,
                    expInc: latestStatDef.hpInc
                };
                mechanicalUpdated = true;
            }
        });
    }

    // Bước 1: Sửa định dạng cục bộ trước cho mọi NPC (VD: "Luyện Khí Tầng hai" -> "Luyện Khí 2 Tầng")
    const preFixListRealms = (list: any[] | undefined) => {
        if (!list) return;
        for (const npc of list) {
            if (!npc || npc.isDead) continue;
            const repaired = repairRealmToWhitelist(npc.realm || '', newKb, false);
            if (repaired && repaired !== npc.realm && validRealms.has(repaired)) {
                npc.realm = repaired;
                isRealmUpdated = true;
                fixedRealmCount++;
            }
        }
    };
    if (newKb.worldConfig?.isCultivationEnabled !== false) {
        preFixListRealms(newKb.discoveredNPCs);
        preFixListRealms(newKb.wives);
        preFixListRealms(newKb.slaves);
        preFixListRealms(newKb.prisoners);
        preFixListRealms(newKb.companions);
    }

    // Thu thập những NPC còn lại thực sự cần AI quy đổi (không có trong validRealms)
    const uniqueNpcsMap = new Map<string, NPC>();
    const collectRemainingWrongNpcs = (list: any[] | undefined) => {
        if (!list) return;
        for (const npc of list) {
            if (!npc?.id || npc.isDead) continue;
            if (!validRealms.has(npc.realm || '') && !uniqueNpcsMap.has(npc.id)) {
                uniqueNpcsMap.set(npc.id, npc);
            }
        }
    };

    if (newKb.worldConfig?.isCultivationEnabled !== false) {
        if (npcsToNormalize && npcsToNormalize.length > 0) {
            for (const srcNpc of npcsToNormalize) {
                if (!srcNpc?.id || srcNpc.isDead) continue;
                const localFixed = repairRealmToWhitelist(srcNpc.realm || '', newKb, false);
                if (!validRealms.has(localFixed)) {
                    uniqueNpcsMap.set(srcNpc.id, srcNpc);
                }
            }
        } else {
            collectRemainingWrongNpcs(newKb.discoveredNPCs);
            collectRemainingWrongNpcs(newKb.wives);
            collectRemainingWrongNpcs(newKb.slaves);
            collectRemainingWrongNpcs(newKb.prisoners);
            collectRemainingWrongNpcs(newKb.companions);
        }
    }

    const aiWrongNpcs = Array.from(uniqueNpcsMap.values());
    const effectiveItems =
        explicitItemsToNormalize !== undefined
            ? explicitItemsToNormalize
            : scanUnnormalizedNonEquipItems(newKb.inventory || []);

    // Bước 2: Gọi 1 lần API gộp cho cả NPC còn sai và vật phẩm chưa chuẩn hóa
    const apiRes = await runUnifiedPowerNormalizationApi(newKb, aiWrongNpcs, effectiveItems);

    if (apiRes.npcResults.length > 0) {
        const applyAiRealmUpdates = (list: any[] | undefined) => {
            if (!list) return;
            for (const npc of list) {
                const updateObj = apiRes.npcResults.find(
                    (r: any) =>
                        (r.id && npc.id && r.id.trim() === npc.id.trim()) ||
                        (r.name && npc.name && r.name.trim().toLowerCase() === npc.name.trim().toLowerCase())
                );
                if (updateObj?.newRealm) {
                    const snappedRealm = repairRealmToWhitelist(
                        ensureValidOrLowestRealm(updateObj.newRealm, newKb),
                        newKb,
                        true
                    );
                    if (snappedRealm !== npc.realm) {
                        npc.realm = snappedRealm;
                        isRealmUpdated = true;
                        fixedRealmCount++;
                    }
                }
            }
        };
        applyAiRealmUpdates(newKb.discoveredNPCs);
        applyAiRealmUpdates(newKb.wives);
        applyAiRealmUpdates(newKb.slaves);
        applyAiRealmUpdates(newKb.prisoners);
        applyAiRealmUpdates(newKb.companions);
    }

    // Bước 3: Đồng bộ chỉ số cơ học cho MC và toàn bộ NPC
    const isOutOfRange = (val: number, expected: number) => {
        if (expected <= 0) return false;
        return val < expected * 0.95 || val > expected * 1.05;
    };

    if (
        newKb.worldConfig?.isCultivationEnabled !== false &&
        newKb.playerStats &&
        !newKb.playerStats.isDead &&
        (newKb.playerStats.thoNguyen === undefined || newKb.playerStats.thoNguyen >= 1)
    ) {
        const mcBase = calculateRealmBaseStats(
            newKb.playerStats.realm || 'Phàm Nhân',
            realmSystem.majorRealms,
            newKb.currentRealmBaseStats,
            realmSystem.minorRealms
        );
        const parsedMc = parseRealm(newKb.playerStats.realm || 'Phàm Nhân', realmSystem);
        const expectedMcThoNguyen = parsedMc.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsedMc.majorIndex);

        const currentMaxHp = newKb.playerStats.baseMaxSinhLuc || 0;
        const currentAtk = newKb.playerStats.baseSucTanCong || 0;
        const currentMaxMp = newKb.playerStats.baseMaxLinhLuc || 0;
        const currentThoNguyen = newKb.playerStats.maxThoNguyen || newKb.playerStats.thoNguyen || 0;
        const currentMaxExp = newKb.playerStats.maxKinhNghiem || 0;

        const isMcDeviant =
            isOutOfRange(currentMaxHp, mcBase.baseMaxSinhLuc) ||
            isOutOfRange(currentAtk, mcBase.baseSucTanCong) ||
            isOutOfRange(currentMaxMp, mcBase.baseMaxLinhLuc) ||
            isOutOfRange(currentThoNguyen, expectedMcThoNguyen) ||
            currentMaxExp !== mcBase.baseMaxSinhLuc;

        if (isMcDeviant) {
            newKb.playerStats.baseMaxSinhLuc = mcBase.baseMaxSinhLuc;
            newKb.playerStats.maxSinhLuc =
                mcBase.baseMaxSinhLuc + (newKb.playerStats.permanentSinhLucBonus || 0);
            if (newKb.playerStats.sinhLuc > newKb.playerStats.maxSinhLuc) {
                newKb.playerStats.sinhLuc = newKb.playerStats.maxSinhLuc;
            }
            newKb.playerStats.baseSucTanCong = mcBase.baseSucTanCong;
            newKb.playerStats.sucTanCong = mcBase.baseSucTanCong;
            newKb.playerStats.baseMaxLinhLuc = mcBase.baseMaxLinhLuc;
            newKb.playerStats.maxLinhLuc = mcBase.baseMaxLinhLuc;
            if (newKb.playerStats.linhLuc > newKb.playerStats.maxLinhLuc) {
                newKb.playerStats.linhLuc = newKb.playerStats.maxLinhLuc;
            }
            newKb.playerStats.maxThoNguyen = expectedMcThoNguyen;
            newKb.playerStats.thoNguyen = Math.min(
                typeof newKb.playerStats.thoNguyen === 'number'
                    ? newKb.playerStats.thoNguyen
                    : expectedMcThoNguyen,
                expectedMcThoNguyen
            );
            newKb.playerStats.maxKinhNghiem = mcBase.baseMaxSinhLuc;
            if (typeof newKb.playerStats.kinhNghiem !== 'number') {
                newKb.playerStats.kinhNghiem = 0;
            } else {
                newKb.playerStats.kinhNghiem = Math.min(
                    newKb.playerStats.kinhNghiem,
                    newKb.playerStats.maxKinhNghiem
                );
            }
            mechanicalUpdated = true;
        }
    }

    const fixNpcListStats = (list: any[]) => {
        if (!list || newKb.worldConfig?.isCultivationEnabled === false) return;
        for (const npc of list) {
            if (npc.isDead || (npc.stats && typeof npc.stats.thoNguyen === 'number' && npc.stats.thoNguyen < 1)) {
                continue;
            }
            const npcBase = calculateRealmBaseStats(
                npc.realm || 'Phàm Nhân',
                realmSystem.majorRealms,
                newKb.currentRealmBaseStats,
                realmSystem.minorRealms
            );
            const parsed = parseRealm(npc.realm || 'Phàm Nhân', realmSystem);
            const expectedThoNguyen = parsed.majorIndex === 0 ? 120 : 100 * Math.pow(2, parsed.majorIndex);

            if (!npc.stats) {
                npc.stats = {
                    baseMaxSinhLuc: npcBase.baseMaxSinhLuc,
                    maxSinhLuc: npcBase.baseMaxSinhLuc,
                    sinhLuc: npcBase.baseMaxSinhLuc,
                    baseSucTanCong: npcBase.baseSucTanCong,
                    sucTanCong: npcBase.baseSucTanCong,
                    baseMaxLinhLuc: npcBase.baseMaxLinhLuc,
                    maxLinhLuc: npcBase.baseMaxLinhLuc,
                    linhLuc: npcBase.baseMaxLinhLuc,
                    baseMaxKinhNghiem: npcBase.baseMaxKinhNghiem,
                    maxKinhNghiem: npcBase.baseMaxKinhNghiem,
                    kinhNghiem: 0,
                    maxThoNguyen: expectedThoNguyen,
                    thoNguyen: expectedThoNguyen
                };
                mechanicalUpdated = true;
                continue;
            }

            const hpToUse = npc.stats.baseMaxSinhLuc || npc.stats.maxSinhLuc || 0;
            const atkToUse = npc.stats.baseSucTanCong || npc.stats.sucTanCong || 0;
            const mpToUse = npc.stats.baseMaxLinhLuc || npc.stats.maxLinhLuc || 0;
            const npcThoNguyen = npc.stats.maxThoNguyen || npc.stats.thoNguyen || 0;
            const npcMaxExp = npc.stats.baseMaxKinhNghiem || npc.stats.maxKinhNghiem || 0;
            const expectedExp = npcBase.baseMaxKinhNghiem;

            const isNpcDeviant =
                isOutOfRange(hpToUse, npcBase.baseMaxSinhLuc) ||
                isOutOfRange(atkToUse, npcBase.baseSucTanCong) ||
                isOutOfRange(mpToUse, npcBase.baseMaxLinhLuc) ||
                isOutOfRange(npcThoNguyen, expectedThoNguyen) ||
                (expectedExp > 0 && (npcMaxExp < expectedExp * 0.99 || npcMaxExp > expectedExp * 1.01));

            if (isNpcDeviant) {
                npc.stats.baseMaxSinhLuc = npcBase.baseMaxSinhLuc;
                npc.stats.maxSinhLuc = npcBase.baseMaxSinhLuc + (npc.stats.permanentSinhLucBonus || 0);
                npc.stats.sinhLuc = npc.stats.maxSinhLuc;
                npc.stats.baseSucTanCong = npcBase.baseSucTanCong;
                npc.stats.sucTanCong = npcBase.baseSucTanCong;
                npc.stats.baseMaxLinhLuc = npcBase.baseMaxLinhLuc;
                npc.stats.maxLinhLuc = npcBase.baseMaxLinhLuc;
                npc.stats.linhLuc = npcBase.baseMaxLinhLuc;
                npc.stats.maxThoNguyen = expectedThoNguyen;
                npc.stats.thoNguyen = expectedThoNguyen;
                npc.stats.baseMaxKinhNghiem = npcBase.baseMaxKinhNghiem;
                npc.stats.maxKinhNghiem = npcBase.baseMaxKinhNghiem;
                npc.stats.kinhNghiem =
                    typeof npc.stats.kinhNghiem !== 'number'
                        ? 0
                        : Math.min(npc.stats.kinhNghiem, npc.stats.maxKinhNghiem);
                mechanicalUpdated = true;
            }
        }
    };

    fixNpcListStats(newKb.discoveredNPCs);
    fixNpcListStats(newKb.wives);
    fixNpcListStats(newKb.slaves);
    fixNpcListStats(newKb.prisoners);
    fixNpcListStats(newKb.companions);

    // Bước 4: Gắn combatSkillBinding cho vật phẩm phi trang bị
    let normalizedItemCount = 0;
    if (Object.keys(apiRes.itemBindings).length > 0) {
        newKb.inventory = (newKb.inventory || []).map((invItem) => {
            const binding = apiRes.itemBindings[invItem.id];
            if (binding) {
                normalizedItemCount++;
                return { ...invItem, combatSkillBinding: binding };
            }
            return invItem;
        });
    }

    return {
        updatedKb: newKb,
        hasChanges: isRealmUpdated || mechanicalUpdated || normalizedItemCount > 0,
        modelUsed: apiRes.modelUsed,
        executionTimeMs: apiRes.executionTimeMs,
        fixedRealmCount,
        normalizedItemCount
    };
}
