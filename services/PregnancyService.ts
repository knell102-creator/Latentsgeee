import { NPC, KnowledgeBase, WorldDate, WorldLoreEntry, VectorMetadata } from '../types';
import {
  getDaysBetweenWorldDates,
  addDaysToWorldDate,
  formatWorldDateShort,
  calculateChildAgeInfo,
} from '../utils/timeUtils';
import { formatPersonForEmbedding, formatLoreForEmbedding } from '../utils/ragUtils';

export interface PregnancyProgressResult {
  messages: string[];
  pendingVectors: VectorMetadata[];
}

export interface TrackedChildInfo {
  child: NPC;
  mother?: NPC;
  motherName: string;
  fatherName: string;
  birthDate: WorldDate;
  ageLabel: string;
  ageYears: number;
  ageMonths: number;
  ageDays: number;
  introducedToMc: boolean;
}

const isWorldDateObject = (val: unknown): val is WorldDate => {
  return (
    typeof val === 'object' &&
    val !== null &&
    typeof (val as WorldDate).day === 'number' &&
    typeof (val as WorldDate).month === 'number' &&
    typeof (val as WorldDate).year === 'number'
  );
};

export class PregnancyService {
  private static readonly REVEAL_DAYS = 30;            // Đúng 1 tháng (30 ngày)
  private static readonly SECOND_TRIMESTER_DAYS = 120; // Từ 4 tháng (120 ngày)
  private static readonly THIRD_TRIMESTER_DAYS = 210;  // Từ 7 tháng (210 ngày)
  private static readonly BIRTH_DAYS = 270;            // Đúng 9 tháng (270 ngày)
  private static readonly CONCEPTION_CHANCE = 0.2;     // 20%

  private static getAllNpcPool(kb: KnowledgeBase): NPC[] {
    const seenIds = new Set<string>();
    const result: NPC[] = [];
    const listNames = ['discoveredNPCs', 'wives', 'slaves', 'prisoners', 'companions'] as const;

    listNames.forEach((listName) => {
      const list = (kb as any)[listName] as NPC[] | undefined;
      if (!Array.isArray(list)) return;
      list.forEach((npc) => {
        if (npc && npc.id && !seenIds.has(npc.id)) {
          seenIds.add(npc.id);
          result.push(npc);
        }
      });
    });

    return result;
  }

  // 1. Roll thụ thai khi có tương tác 'sex'
  public static checkConception(
    npc: any,
    fatherId: string = 'player',
    fatherName: string = 'Người chơi',
    currentWorldDate?: WorldDate,
    currentTurn?: number
  ): boolean {
    if (npc.gender !== 'Nữ' || (npc.pregnancy && npc.pregnancy.isPregnant)) {
      return false; // Không đủ điều kiện
    }

    const roll = Math.random();
    if (roll <= this.CONCEPTION_CHANCE) {
      const safeDate: WorldDate = currentWorldDate
        ? { ...currentWorldDate }
        : { day: 1, month: 1, year: 1, timeOfDay: 'Sáng' };

      npc.pregnancy = {
        isPregnant: true,
        fatherId: fatherId,
        fatherName: fatherName,
        currentTurn: 0,
        conceptionTurn: currentTurn,
        conceptionDate: safeDate,
        isRevealed: false,
        secondTrimesterNotified: false,
        thirdTrimesterNotified: false,
        childGenerated: false,
      };
      return true;
    }
    return false;
  }

  // Chuẩn hóa conceptionDate cho save cũ thiếu ngày thụ thai (thuần theo ngày tháng, không nội suy theo lượt)
  private static ensureConceptionDate(npc: NPC, currentDate: WorldDate): WorldDate {
    const preg = npc.pregnancy!;
    if (isWorldDateObject(preg.conceptionDate)) {
      return preg.conceptionDate;
    }
    const normalizedDate: WorldDate = { ...currentDate };
    preg.conceptionDate = normalizedDate;
    preg.isRevealed = false;
    preg.secondTrimesterNotified = false;
    preg.thirdTrimesterNotified = false;
    preg.discoveredAtDate = undefined;
    return normalizedDate;
  }

  // 2. Cập nhật tiến độ thai kỳ theo thời gian trong game (xả toàn bộ thông báo mốc đã vượt qua nếu skip time)
  public static progressPregnancies(kb: KnowledgeBase): PregnancyProgressResult {
    const systemMessages: string[] = [];
    const pendingVectors: VectorMetadata[] = [];
    const currentDate: WorldDate = kb.worldDate || { day: 1, month: 1, year: 1, timeOfDay: 'Sáng' };

    const allNpcLists = [
      'discoveredNPCs',
      'wives',
      'slaves',
      'prisoners',
    ] as const;

    const processedNpcIds = new Set<string>();

    allNpcLists.forEach((listName) => {
      const list = (kb as any)[listName] as NPC[] | undefined;
      if (!list) return;

      list.forEach((npc) => {
        if (!npc || processedNpcIds.has(npc.id)) return;
        processedNpcIds.add(npc.id);

        if (npc.pregnancy && npc.pregnancy.isPregnant && !npc.pregnancy.childGenerated) {
          const preg = npc.pregnancy;

          const conceptionDate = this.ensureConceptionDate(npc, currentDate);
          const daysElapsed = getDaysBetweenWorldDates(conceptionDate, currentDate);
          const isSkippedPastRevealOrBirth = daysElapsed >= this.SECOND_TRIMESTER_DAYS;

          // Mốc 1: Tròn 1 tháng (30 ngày) -> Thông báo phát hiện mang thai
          if (daysElapsed >= this.REVEAL_DAYS && !preg.isRevealed) {
            const revealDate = addDaysToWorldDate(conceptionDate, this.REVEAL_DAYS);
            preg.isRevealed = true;
            preg.discoveredAtDate = revealDate;
            if (!npc.history) npc.history = [];
            npc.history.push(
              `[${formatWorldDateShort(revealDate)}] Bắt đầu có dấu hiệu nôn nghén, mang thai.`
            );
            systemMessages.push(
              isSkippedPastRevealOrBirth
                ? `[HỆ THỐNG]: [${formatWorldDateShort(revealDate)}] ${npc.name} dạo này thường xuyên thấy người mệt mỏi, nôn nghén. Có vẻ như mầm sống mới đã đâm chồi!`
                : `[HỆ THỐNG]: ${npc.name} dạo này thường xuyên thấy người mệt mỏi, nôn nghén. Có vẻ như mầm sống mới đã đâm chồi!`
            );
          }

          // Mốc 2: Tròn 4 tháng (120 ngày) -> Bụng nhô cao
          if (daysElapsed >= this.SECOND_TRIMESTER_DAYS && !preg.secondTrimesterNotified) {
            const date4m = addDaysToWorldDate(conceptionDate, this.SECOND_TRIMESTER_DAYS);
            preg.secondTrimesterNotified = true;
            if (!npc.history) npc.history = [];
            npc.history.push(
              `[${formatWorldDateShort(date4m)}] Mang thai được 4 tháng, bụng đã nhô cao rõ rệt.`
            );
            systemMessages.push(
              `[HỆ THỐNG]: [${formatWorldDateShort(date4m)}] ${npc.name} mang thai đã bước sang tháng thứ 4, bụng đã nhô cao, di chuyển cẩn trọng.`
            );
          }

          // Mốc 3: Tròn 7 tháng (210 ngày) -> Bụng lớn vượt mặt
          if (daysElapsed >= this.THIRD_TRIMESTER_DAYS && !preg.thirdTrimesterNotified) {
            const date7m = addDaysToWorldDate(conceptionDate, this.THIRD_TRIMESTER_DAYS);
            preg.thirdTrimesterNotified = true;
            if (!npc.history) npc.history = [];
            npc.history.push(
              `[${formatWorldDateShort(date7m)}] Mang thai được 7 tháng, bụng lớn vượt mặt, sắp đến ngày lâm bồn.`
            );
            systemMessages.push(
              `[HỆ THỐNG]: [${formatWorldDateShort(date7m)}] ${npc.name} mang thai đã bước sang tháng thứ 7, bụng lớn vượt mặt, có thể lâm bồn bất cứ lúc nào.`
            );
          }

          // Mốc 4: Đúng 9 tháng (270 ngày) -> Sinh con (tính đúng ngày sinh = conceptionDate + 270 ngày)
          if (daysElapsed >= this.BIRTH_DAYS && !preg.childGenerated) {
            const actualBirthDate = addDaysToWorldDate(conceptionDate, this.BIRTH_DAYS);
            const { child, vectors } = this.handleBirth(npc, kb, actualBirthDate);
            pendingVectors.push(...vectors);
            systemMessages.push(
              `[HỆ THỐNG]: [${formatWorldDateShort(actualBirthDate)}] TIN VUI! ${npc.name} đã hạ sinh một đứa trẻ hồng hào (${child.gender === 'Nam' ? 'Bé trai' : 'Bé gái'}: ${child.name}). Mẫu tử bình an! Nhân vật mới đã xuất hiện.`
            );
          }
        }
      });
    });

    return { messages: systemMessages, pendingVectors };
  }

  // 3. Logic sinh con, tạo NPC mới (kèm birthDate), ghi vào tri thức thế giới & chuẩn bị metadata vector hóa
  private static handleBirth(
    mother: NPC,
    kb: KnowledgeBase,
    birthDate: WorldDate
  ): { child: NPC; vectors: VectorMetadata[] } {
    mother.pregnancy!.childGenerated = true;
    mother.pregnancy!.isPregnant = false;

    const fatherName = mother.pregnancy?.fatherName || kb.playerStats?.name || 'Người chơi';
    const fatherId = mother.pregnancy?.fatherId || 'player';
    const isMale = Math.random() > 0.5;
    const birthTimeSuffix = `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const childId = `child-${mother.id}-${birthTimeSuffix}`;
    const childName = `Con của ${mother.name}`;
    const birthDateText = formatWorldDateShort(birthDate);

    const newChild: NPC = {
      id: childId,
      name: childName,
      gender: isMale ? 'Nam' : 'Nữ',
      race: mother.race || 'Người',
      personalityTraits: ['Ngây thơ', 'Phụ thuộc'],
      description: `Đứa con máu mủ của ${mother.name} và ${fatherName}. Chào đời vào ${birthDateText}.`,
      realm: 'Phàm Nhân',
      affinity: 100,
      relationshipToPlayer: 'Con cái',
      locationId: mother.locationId || kb.currentLocationId,
      birthDate: { ...birthDate },
      motherId: mother.id,
      motherName: mother.name,
      fatherId,
      fatherName,
      introducedToMc: false,
      relationships: [
        { targetId: fatherId, targetName: fatherName, type: 'Cha' },
        { targetId: mother.id, targetName: mother.name, type: 'Mẹ' },
      ],
      history: [`Chào đời vào ${birthDateText}, là con của ${fatherName} và ${mother.name}.`],
    } as NPC;

    if (!kb.discoveredNPCs) kb.discoveredNPCs = [];
    kb.discoveredNPCs.push(newChild);

    if (!mother.history) mother.history = [];
    mother.history.push(`[${birthDateText}] Hạ sinh ${newChild.name} (cha: ${fatherName}).`);

    // Ghi thêm vào tri thức thế giới (World Lore)
    if (!kb.worldLore) kb.worldLore = [];
    const newLore: WorldLoreEntry = {
      id: `lore-birth-${childId}`,
      title: `Huyết thống: ${childName} (${mother.name} & ${fatherName})`,
      content: `${childName} (giới tính ${newChild.gender}) là con của ${fatherName} và ${mother.name}, được sinh ra vào ${birthDateText}.`,
    };
    kb.worldLore.push(newLore);

    const vectorsToCreate: VectorMetadata[] = [
      {
        entityId: newChild.id,
        entityType: 'npc',
        text: formatPersonForEmbedding(newChild),
      },
      {
        entityId: newLore.id,
        entityType: 'lore',
        text: formatLoreForEmbedding(newLore),
      },
    ];

    return { child: newChild, vectors: vectorsToCreate };
  }

  // 4. Đánh dấu cơ học khi lời kể AI đã thực sự miêu tả mẹ gặp lại và giới thiệu NPC con cho MC
  public static markIntroducedChildren(kb: KnowledgeBase, newlyGeneratedNarration?: string): void {
    if (!newlyGeneratedNarration || !newlyGeneratedNarration.trim()) return;

    const currentDate: WorldDate = kb.worldDate || { day: 1, month: 1, year: 1, timeOfDay: 'Sáng' };
    const lowerNarration = newlyGeneratedNarration.toLowerCase();
    const mcName = kb.worldConfig?.playerName || kb.playerStats?.name || 'MC';
    const childKeywords = [
      'tuổi',
      'đứa bé',
      'đứa trẻ',
      'bé trai',
      'bé gái',
      'hài tử',
      'con của',
      'con trai',
      'con gái',
      'tiểu tử',
      'nha đầu',
      'giới thiệu',
      'chào cha',
      'chào phụ thân',
    ];

    const allNpcs = this.getAllNpcPool(kb);

    (kb.discoveredNPCs || []).forEach((npc) => {
      if (!npc.birthDate || npc.introducedToMc !== false) return;

      const childNameLower = (npc.name || '').toLowerCase();
      const motherNameLower = (npc.motherName || '').toLowerCase();

      const mentionsChildDirectly = childNameLower.length > 0 && lowerNarration.includes(childNameLower);
      const mentionsMother = motherNameLower.length > 0 && lowerNarration.includes(motherNameLower);
      const mentionsChildConcept = childKeywords.some((kw) => lowerNarration.includes(kw));

      if (mentionsChildDirectly || (mentionsMother && mentionsChildConcept)) {
        npc.introducedToMc = true;
        const ageInfo = calculateChildAgeInfo(npc.birthDate, currentDate);
        if (!npc.history) npc.history = [];
        npc.history.push(
          `[${formatWorldDateShort(currentDate)}] Lần đầu được ${npc.motherName || 'mẹ'} dẫn ra gặp và giới thiệu với ${mcName} (lúc ${ageInfo.label}).`
        );

        // Nếu mẹ cũng có mặt trong pool, reset reunionCounter để đồng bộ
        if (npc.motherId) {
          const motherNpc = allNpcs.find((m) => m.id === npc.motherId);
          if (motherNpc) {
            motherNpc.reunionCounter = 0;
          }
        }
      }
    });
  }

  // 5. Trích xuất toàn bộ danh sách con có ngày sinh kèm độ tuổi chính xác hiện tại (cơ học)
  public static getAllTrackedChildren(kb: KnowledgeBase): TrackedChildInfo[] {
    const currentDate: WorldDate = kb.worldDate || { day: 1, month: 1, year: 1, timeOfDay: 'Sáng' };
    const allNpcs = this.getAllNpcPool(kb);
    const result: TrackedChildInfo[] = [];

    allNpcs.forEach((npc) => {
      if (!npc.birthDate) return;
      const ageInfo = calculateChildAgeInfo(npc.birthDate, currentDate);
      const mother = npc.motherId
        ? allNpcs.find((m) => m.id === npc.motherId)
        : allNpcs.find((m) => npc.motherName && m.name === npc.motherName);

      result.push({
        child: npc,
        mother,
        motherName: npc.motherName || mother?.name || 'Không rõ',
        fatherName: npc.fatherName || kb.playerStats?.name || 'Người chơi',
        birthDate: npc.birthDate,
        ageLabel: ageInfo.label,
        ageYears: ageInfo.years,
        ageMonths: ageInfo.months,
        ageDays: ageInfo.days,
        introducedToMc: npc.introducedToMc !== false,
      });
    });

    return result;
  }

  // 6. Lấy dữ liệu bơm vào Prompt theo số ngày/tháng mang thai thực tế trong game
  public static getPregnancyContext(npc: any, currentWorldDate?: WorldDate): string {
    if (!npc.pregnancy?.isPregnant || !npc.pregnancy?.isRevealed) return '';
    if (!currentWorldDate || !isWorldDateObject(npc.pregnancy.conceptionDate)) return '';

    const daysElapsed = getDaysBetweenWorldDates(npc.pregnancy.conceptionDate, currentWorldDate);

    if (daysElapsed < this.SECOND_TRIMESTER_DAYS) {
      return `\n[BỐI CẢNH NGOÀI ĐỜI]: ${npc.name} đang mang thai giai đoạn đầu (1 - 3 tháng), thỉnh thoảng có biểu hiện mệt mỏi, chán ăn, nôn nghén nhẹ.`;
    } else if (daysElapsed < this.THIRD_TRIMESTER_DAYS) {
      return `\n[BỐI CẢNH NGOÀI ĐỜI]: ${npc.name} đang mang thai (4 - 6 tháng), bụng đã nhô cao, di chuyển cẩn trọng, là phụ nữ đang mang thai rõ rệt.`;
    } else {
      return `\n[BỐI CẢNH NGOÀI ĐỜI]: ${npc.name} đang mang thai giai đoạn cuối (7 - 9 tháng), bụng lớn vượt mặt, có thể lâm bồn sinh nở bất cứ lúc nào.`;
    }
  }
}


