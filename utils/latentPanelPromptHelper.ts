export interface NegativePromptSanitizeResult {
  sanitized: string;
  removedConflicts: string[];
}

const MULTI_PANEL_PROMPT_REGEX =
  /\b(2\s*panels?|3\s*panels?|triptych|split\s*view|2koma|3koma|left\s*panel|middle\s*panel|right\s*panel|multiple\s*views)\b/i;

const MULTI_PANEL_CONFLICT_UC_TAGS = [
  'duplicate character',
  'cloned character',
  'same face twice',
  'comic',
  'western comic style',
];

/**
 * Kiểm tra xem prompt có phải là bố cục nhiều khung (2-3 panels / split view / triptych) hay không.
 */
export function isMultiPanelImagePrompt(promptText: string): boolean {
  if (!promptText || !promptText.trim()) return false;
  return MULTI_PANEL_PROMPT_REGEX.test(promptText);
}

export function isAoDaiImagePrompt(promptText: string): boolean {
  if (!promptText || !promptText.trim()) return false;
  return /\b(vietnamese\s+ao\s*dai|ao\s*dai)\b/i.test(promptText);
}

const AO_DAI_ANTI_CLING_UC_TAGS = [
  'vacuum-sealed clothes',
  'skintight dress',
  'bodycon',
  'clingy fabric',
  'boob socks',
];

/**
 * Khi tạo ảnh đa khung (2-3 panels) hoặc ảnh mặc áo dài Việt Nam:
 * - Đa khung: tạm thời lọc bỏ các từ khóa UC gây xung đột với việc lặp lại nhân vật qua nhiều khung.
 * - Áo dài: tạm thời gỡ `mandarin collar` khỏi UC để không triệt tiêu cổ trụ của áo dài,
 *   đồng thời bổ sung các tag chặn hiệu ứng bó sát dính da (vacuum-sealed / skintight / bodycon).
 */
export function sanitizeNegativePromptForMultiPanel(
  negativePrompt: string,
  isMultiPanel: boolean,
  isAoDai: boolean = false
): NegativePromptSanitizeResult {
  const raw = (negativePrompt || '').trim();
  if (!raw && !isAoDai) {
    return {
      sanitized: raw,
      removedConflicts: [],
    };
  }
  if (!isMultiPanel && !isAoDai) {
    return {
      sanitized: raw,
      removedConflicts: [],
    };
  }

  const conflictSet = new Set<string>();
  if (isMultiPanel) {
    for (const t of MULTI_PANEL_CONFLICT_UC_TAGS) {
      conflictSet.add(t.toLowerCase());
    }
  }
  if (isAoDai) {
    conflictSet.add('mandarin collar');
  }

  const removedConflicts: string[] = [];
  const keptTokens: string[] = [];
  const keptNormalized = new Set<string>();

  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ');
    if (conflictSet.has(normalized)) {
      if (!removedConflicts.includes(trimmed)) {
        removedConflicts.push(trimmed);
      }
      continue;
    }
    keptTokens.push(trimmed);
    keptNormalized.add(normalized);
  }

  if (isAoDai) {
    for (const antiClingTag of AO_DAI_ANTI_CLING_UC_TAGS) {
      if (!keptNormalized.has(antiClingTag)) {
        keptTokens.push(antiClingTag);
        keptNormalized.add(antiClingTag);
      }
    }
  }

  return {
    sanitized: keptTokens.join(', '),
    removedConflicts,
  };
}
