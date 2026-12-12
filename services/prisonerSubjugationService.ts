import { Prisoner, KnowledgeBase } from '../types';

export const isPrisonerSubjugated = (prisoner: Prisoner | undefined | null): boolean => {
    return Boolean(prisoner && prisoner.isSubjugated === true);
};

export const getPrisonerSubjugationCost = (prisoner: Prisoner | undefined | null): number => {
    if (!prisoner) return 100;
    const rawMaxHp = prisoner.stats?.maxSinhLuc ?? prisoner.stats?.baseMaxSinhLuc ?? (prisoner as any).maxHp ?? 100;
    return Math.max(1, Math.floor(Number(rawMaxHp) || 100));
};

export const formatSubjugationCost = (cost: number): string => {
    return cost.toLocaleString('vi-VN');
};

export const subjugatePrisonerInKb = (
    prevKb: KnowledgeBase,
    prisonerId: string
): { updatedKb: KnowledgeBase; success: boolean; error?: string; prisonerName?: string; cost: number } => {
    const prisonerIndex = (prevKb.prisoners || []).findIndex(p => p.id === prisonerId);
    if (prisonerIndex === -1) {
        return { updatedKb: prevKb, success: false, error: 'Không tìm thấy tù nhân.', cost: 0 };
    }

    const targetPrisoner = prevKb.prisoners[prisonerIndex];
    if (isPrisonerSubjugated(targetPrisoner)) {
        return { updatedKb: prevKb, success: false, error: 'Tù nhân này đã được thu phục trước đó.', cost: 0 };
    }

    const cost = getPrisonerSubjugationCost(targetPrisoner);
    const currencyName = prevKb.worldConfig?.currencyName || 'Linh Thạch';

    if ((prevKb.playerStats?.currency ?? 0) < cost) {
        return {
            updatedKb: prevKb,
            success: false,
            error: `Không đủ ${currencyName} để thu phục! Cần ${formatSubjugationCost(cost)} ${currencyName}.`,
            cost
        };
    }

    const newKb: KnowledgeBase = JSON.parse(JSON.stringify(prevKb));
    newKb.playerStats.currency -= cost;

    const targetInNewKb = newKb.prisoners[prisonerIndex];
    targetInNewKb.isSubjugated = true;
    targetInNewKb.satisfaction = 100;

    return {
        updatedKb: newKb,
        success: true,
        prisonerName: targetInNewKb.name,
        cost
    };
};

export const canPrisonerJoinCombat = (entity: any): boolean => {
    if (!entity) return false;
    if (entity.entityType === 'prisoner' || 'resistance' in entity) {
        return isPrisonerSubjugated(entity);
    }
    return true;
};
