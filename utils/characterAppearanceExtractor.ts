import { KnowledgeBase } from '../types';

export interface TurnCharacterAppearancesResult {
  appearanceContextText: string;
  matchedNames: string[];
}

interface CandidateProfile {
  id: string;
  name: string;
  title?: string;
  roleLabel: string;
  gender?: string;
  race?: string;
  appearanceText: string;
  priority: number;
}

const INVALID_APPEARANCE_VALUES = new Set([
  '',
  'không có',
  'không có thông tin',
  'không có thông tin trang phục/bề ngoài',
  'chưa rõ',
  'không rõ',
  'none',
  'n/a',
]);

const MAX_MATCHED_NPCS = 6;
const MAX_APPEARANCE_CHARS = 650;

function normalizeText(text: string): string {
  return (text || '')
    .normalize('NFC')
    .toLowerCase()
    .trim();
}

function normalizeNoDiacritics(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function pickBestAppearanceText(
  avatarAppearance?: string,
  appearance?: string,
  fallbackDescription?: string
): string {
  const candidates = [avatarAppearance, appearance, fallbackDescription];
  for (const raw of candidates) {
    const cleaned = (raw || '').replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;
    if (INVALID_APPEARANCE_VALUES.has(cleaned.toLowerCase())) continue;
    if (cleaned.length > MAX_APPEARANCE_CHARS) {
      return `${cleaned.slice(0, MAX_APPEARANCE_CHARS).trim()}...`;
    }
    return cleaned;
  }
  return '';
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function containsWholeTerm(haystackLower: string, termLower: string): boolean {
  if (!haystackLower || !termLower || termLower.length < 2) return false;
  const escaped = escapeRegExp(termLower);
  const regex = new RegExp(`(?:^|[^a-z0-9à-ỹđ_])${escaped}(?:$|[^a-z0-9à-ỹđ_])`, 'i');
  return regex.test(haystackLower);
}

function extractDialogueIdentifiers(rawContent: string): Set<string> {
  const found = new Set<string>();
  if (!rawContent) return found;

  const normalized = rawContent
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\?\$?\{?DIALOGUE_MARKER\}?/g, '##');

  const markerRegex = /##([^|#\n]+)\|[^#\n]*##/g;
  let match: RegExpExecArray | null;
  while ((match = markerRegex.exec(normalized)) !== null) {
    const rawId = (match[1] || '').trim();
    if (rawId) {
      found.add(rawId);
      found.add(normalizeNoDiacritics(rawId));
    }
  }
  return found;
}

function resolveExplicitGenderTag(gender?: string): string {
  const g = normalizeNoDiacritics(gender || '');
  if (!g || g === 'khong ro' || g === 'unknown') return '';
  if (g === 'nu' || g === 'female' || g === 'girl' || g === 'woman') {
    return 'Giới tính: NỮ (Nếu không phải bé gái/bà lão -> BẮT BUỘC mô tả phụ nữ trưởng thành, phát dục đầy đủ 18-30 tuổi: 1girl / young adult woman / fully developed female body)';
  }
  if (g === 'nam' || g === 'male' || g === 'boy' || g === 'man') {
    return 'Giới tính: NAM (BẮT BUỘC dùng tag nam: 1boy / male — chỉ vẽ mờ nhạt/bóng đổ khi thật sự cần)';
  }
  return `Giới tính: ${String(gender).trim()}`;
}

function formatCharacterLine(params: {
  name: string;
  roleLabel: string;
  gender?: string;
  race?: string;
  appearanceText: string;
}): string {
  const metaParts = [params.roleLabel];
  const explicitGender = resolveExplicitGenderTag(params.gender);
  if (explicitGender) {
    metaParts.push(explicitGender);
  }
  if (params.race && params.race.trim()) {
    metaParts.push(params.race.trim());
  }
  return `- [${params.name} (${metaParts.join(' | ')})]: ${params.appearanceText}`;
}

/**
 * Quét cơ học hoàn toàn (0 API call) nội dung lời kể của một lượt chơi để:
 * 1) Luôn lấy mô tả vẻ ngoài của MC (nếu có trong KnowledgeBase)
 * 2) Tìm các NPC / Đạo Lữ / Đồng Hành / Nô Lệ / Tù Nhân / Sư Phụ được nhắc tên hoặc thoại trong lượt đó
 *    và tiêm kèm mô tả vẻ ngoài của họ.
 */
export function buildTurnCharacterAppearancesText(
  rawContent: string,
  displayedNarration: string,
  knowledgeBase?: KnowledgeBase
): TurnCharacterAppearancesResult {
  if (!knowledgeBase) {
    return { appearanceContextText: '', matchedNames: [] };
  }

  const lines: string[] = [];
  const matchedNames: string[] = [];

  // 1. Lấy vẻ ngoài & giới tính của MC (luôn ưu tiên tiêm vào mỗi lượt minh họa)
  const mcName = (knowledgeBase.worldConfig?.playerName || '').trim() || 'Nhân vật chính (MC)';
  const mcGender = knowledgeBase.worldConfig?.playerGender;
  const mcAppearance = pickBestAppearanceText(
    knowledgeBase.playerStats?.avatarAppearance,
    knowledgeBase.playerStats?.appearance,
    knowledgeBase.worldConfig?.playerStartingTraits || knowledgeBase.playerStats?.description
  );

  if (mcAppearance || resolveExplicitGenderTag(mcGender)) {
    lines.push(
      formatCharacterLine({
        name: mcName,
        roleLabel: 'MC',
        gender: mcGender,
        race: knowledgeBase.worldConfig?.playerRace,
        appearanceText:
          mcAppearance || '(Chưa có mô tả ngoại hình chi tiết — BẮT BUỘC giữ đúng giới tính đã khai báo)',
      })
    );
    matchedNames.push(`${mcName} (MC)`);
  }

  // 2. Gom tất cả ứng viên NPC trong KnowledgeBase (khử trùng lặp theo id và tên)
  const poolById = new Map<string, CandidateProfile>();
  const registerGroup = (list: any[] | undefined, roleLabel: string, priority: number) => {
    if (!Array.isArray(list)) return;
    for (const entity of list) {
      if (!entity || !entity.name) continue;
      const rawAppearanceText = pickBestAppearanceText(
        entity.avatarAppearance,
        entity.appearance,
        entity.description
      );
      const hasKnownGender = Boolean(resolveExplicitGenderTag(entity.gender));
      if (!rawAppearanceText && !hasKnownGender) continue;

      const appearanceText =
        rawAppearanceText ||
        '(Chưa có mô tả ngoại hình chi tiết — BẮT BUỘC giữ đúng giới tính đã khai báo)';

      const entityId = String(entity.id || entity.name);
      const existing = poolById.get(entityId);
      if (!existing || priority > existing.priority) {
        poolById.set(entityId, {
          id: entityId,
          name: String(entity.name).trim(),
          title: entity.title ? String(entity.title).trim() : undefined,
          roleLabel,
          gender: entity.gender,
          race: entity.race,
          appearanceText,
          priority,
        });
      }
    }
  };

  registerGroup(knowledgeBase.discoveredNPCs, 'NPC', 1);
  registerGroup(knowledgeBase.prisoners, 'Tù Nhân', 2);
  registerGroup(knowledgeBase.slaves, 'Nô Lệ', 3);
  registerGroup(knowledgeBase.companions, 'Đồng Hành', 4);
  registerGroup(knowledgeBase.wives, 'Đạo Lữ', 5);
  if (knowledgeBase.master) {
    registerGroup([knowledgeBase.master], 'Sư Phụ / Chủ Nhân', 6);
  }

  if (poolById.size === 0) {
    return {
      appearanceContextText: lines.join('\n'),
      matchedNames,
    };
  }

  // 3. Quét nội dung lượt truyện để tìm các NPC được nhắc tên hoặc có lời thoại
  const searchCorpus = `${displayedNarration || ''}\n${rawContent || ''}`;
  const corpusLower = normalizeText(searchCorpus);
  const corpusNoDiacritics = normalizeNoDiacritics(searchCorpus);
  const dialogueIds = extractDialogueIdentifiers(rawContent);
  const normalizedMcName = normalizeText(mcName);

  const matchedNpcs: CandidateProfile[] = [];
  const seenNamesLower = new Set<string>([normalizedMcName]);

  for (const candidate of poolById.values()) {
    const nameLower = normalizeText(candidate.name);
    if (!nameLower || seenNamesLower.has(nameLower)) continue;

    const idNoDiacritics = normalizeNoDiacritics(candidate.id);
    const nameNoDiacritics = normalizeNoDiacritics(candidate.name);

    const matchedByDialogueId =
      dialogueIds.has(candidate.id) ||
      dialogueIds.has(idNoDiacritics) ||
      dialogueIds.has(nameNoDiacritics);

    const matchedByName =
      containsWholeTerm(corpusLower, nameLower) ||
      (candidate.title && candidate.title.length >= 3
        ? containsWholeTerm(corpusLower, normalizeText(candidate.title))
        : false) ||
      (nameNoDiacritics.length >= 4 && containsWholeTerm(corpusNoDiacritics, nameNoDiacritics));

    if (matchedByDialogueId || matchedByName) {
      seenNamesLower.add(nameLower);
      matchedNpcs.push(candidate);
    }
  }

  matchedNpcs
    .sort((a, b) => b.priority - a.priority)
    .slice(0, MAX_MATCHED_NPCS)
    .forEach((npc) => {
      lines.push(
        formatCharacterLine({
          name: npc.name,
          roleLabel: npc.roleLabel,
          gender: npc.gender,
          race: npc.race,
          appearanceText: npc.appearanceText,
        })
      );
      matchedNames.push(npc.name);
    });

  return {
    appearanceContextText: lines.join('\n'),
    matchedNames,
  };
}
