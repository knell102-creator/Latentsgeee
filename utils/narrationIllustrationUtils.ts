import { KnowledgeBase } from '../types';
import { extractMainStoryContent } from './journalParser';
import { diceCoefficient } from './questUtils';

const normalizeForSpeakerMatch = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/npc-(start-)?/g, '')
    .replace(/[_]/g, ' ')
    .replace(/[-]/g, ' ')
    .trim();

function resolveSpeakerName(charIdentifier: string, knowledgeBase?: KnowledgeBase): string {
  const playerIdNames = ['player', 'nguoichoi', 'nguoi_choi', 'mc'];
  const normalizedCharIdentifier = charIdentifier.toLowerCase();

  if (
    knowledgeBase &&
    (playerIdNames.includes(normalizedCharIdentifier) ||
      normalizedCharIdentifier === (knowledgeBase.worldConfig?.playerName || '').toLowerCase())
  ) {
    return knowledgeBase.worldConfig?.playerName || 'Người Chơi';
  }

  if (knowledgeBase) {
    const searchPool = [
      ...(knowledgeBase.discoveredNPCs || []),
      ...(knowledgeBase.wives || []),
      ...(knowledgeBase.companions || []),
      ...(knowledgeBase.slaves || []),
      ...(knowledgeBase.prisoners || []),
      knowledgeBase.master,
    ].filter((n): n is NonNullable<typeof n> => Boolean(n));

    let match = searchPool.find((n) => n.id === charIdentifier);
    if (match?.name) return match.name;

    let cleanedInput = charIdentifier.replace(/^npc-(start-)?/gi, '');
    cleanedInput = cleanedInput.replace(/[-\s_]?\d{10,15}([-\s_][a-z0-9]{5})?$/gi, '');
    cleanedInput = cleanedInput.replace(/[-\s_](?=[a-z]*[0-9])[a-z0-9]{5}$/gi, '').trim();

    if (cleanedInput) {
      const targetNormCleaned = normalizeForSpeakerMatch(cleanedInput);
      match = searchPool.find((n) => n.name && normalizeForSpeakerMatch(n.name) === targetNormCleaned);
      if (match?.name) return match.name;
    }

    const targetNormOriginal = normalizeForSpeakerMatch(charIdentifier);
    match = searchPool.find((n) => n.name && normalizeForSpeakerMatch(n.name) === targetNormOriginal);
    if (match?.name) return match.name;

    match = searchPool.find((n) => n.id && normalizeForSpeakerMatch(n.id) === targetNormOriginal);
    if (match?.name) return match.name;

    match = searchPool.find((n) => {
      if (!n.name) return false;
      const npcNameNorm = normalizeForSpeakerMatch(n.name);
      return targetNormOriginal.includes(npcNameNorm) || npcNameNorm.includes(targetNormOriginal);
    });
    if (match?.name) return match.name;

    let bestMatchName = '';
    let highestScore = 0.7;
    searchPool.forEach((n) => {
      if (!n.name) return;
      const score = diceCoefficient(targetNormOriginal, normalizeForSpeakerMatch(n.name));
      if (score > highestScore) {
        highestScore = score;
        bestMatchName = n.name;
      }
    });
    if (bestMatchName) return bestMatchName;
  }

  let cleanedName = charIdentifier.replace(/^npc-(start-)?/gi, '');
  cleanedName = cleanedName.replace(/[-\s_]?\d{10,15}([-\s_][a-z0-9]{5})?$/gi, '');
  cleanedName = cleanedName.replace(/[-\s_][a-z0-9]{5}$/gi, '').trim();

  if (cleanedName) {
    cleanedName = cleanedName.replace(/[-\s_](?=[a-z]*[0-9])[a-z0-9]{5}$/gi, '');
    return cleanedName
      .replace(/[_]/g, ' ')
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  return 'Nhân vật';
}

function formatDialogueMarker(innerContent: string, knowledgeBase?: KnowledgeBase): string {
  const isNpcOrPlayerDialogue =
    innerContent.includes('|') ||
    innerContent.startsWith('player') ||
    innerContent.startsWith('nguoichoi') ||
    innerContent.startsWith('mc');

  if (!isNpcOrPlayerDialogue) {
    return innerContent.trim();
  }

  let charIdentifier = '';
  let speech = '';

  if (innerContent.includes('|')) {
    const firstPipeIndex = innerContent.indexOf('|');
    charIdentifier = innerContent.substring(0, firstPipeIndex).trim();
    const remaining = innerContent.substring(firstPipeIndex + 1).trim();

    if (remaining.includes('|')) {
      const secondPipeIndex = remaining.indexOf('|');
      speech = remaining.substring(secondPipeIndex + 1).trim();
    } else {
      const quoteIndices = [remaining.indexOf('"'), remaining.indexOf('“'), remaining.indexOf("'")].filter(
        (idx) => idx !== -1
      );
      if (quoteIndices.length > 0) {
        const firstQuoteIndex = Math.min(...quoteIndices);
        speech = remaining.substring(firstQuoteIndex).trim();
      } else {
        speech = remaining;
      }
    }
  } else {
    charIdentifier = 'player';
    speech = innerContent;
  }

  let cleanSpeech = speech.trim();
  if (
    (cleanSpeech.startsWith('"') && cleanSpeech.endsWith('"')) ||
    (cleanSpeech.startsWith('“') && cleanSpeech.endsWith('”'))
  ) {
    cleanSpeech = cleanSpeech.substring(1, cleanSpeech.length - 1).trim();
  }

  if (!cleanSpeech) {
    return '';
  }

  const speakerName = resolveSpeakerName(charIdentifier, knowledgeBase);
  return `${speakerName}: "${cleanSpeech}"`;
}

/**
 * Trích xuất toàn bộ nội dung lời kể đang hiển thị ở một lượt chơi (bao gồm văn xuôi và lời thoại đã giải mã tên nhân vật)
 * để đưa làm input cho modal Gemini & Latent.moe AI Studio Bridge.
 */
export function extractDisplayedNarrationForIllustration(
  rawContent: string,
  knowledgeBase?: KnowledgeBase
): string {
  if (!rawContent) return '';

  const normalized = rawContent.replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  let processed = extractMainStoryContent(normalized);

  processed = processed.replace(/\\?\$?\{?DIALOGUE_MARKER\}?/g, '##');
  processed = processed.replace(/##([^|#\n]+\|[^|#\n]+\|)##([^#\n]+)##/g, '##$1$2##');

  // Ẩn các thẻ không hiển thị trên giao diện đọc truyện giống FormattedNarration
  processed = processed.replace(/<(npc_thought|secret_action)(?:\s+[^>]*)?>[\s\S]*?<\/\s*\1\s*>/gi, '');
  processed = processed.replace(/<transaction\s+[^>]*\/>/gi, '');

  // Chuyển các khối thoại ##char|emoji|speech## thành dạng "Tên: \"lời thoại\""
  processed = processed.replace(/##(.*?)##/gs, (_, innerContent: string) =>
    formatDialogueMarker(innerContent, knowledgeBase)
  );

  // Giữ nội dung trong các thẻ inline hiển thị và loại bỏ vỏ thẻ XML còn sót
  processed = processed.replace(
    /<(exp|thought|status|important|entity|system|system_analysis)(?:\s+[^>]*)?>([\s\S]*?)<\/\s*\1\s*>/gi,
    (_, tagName: string, innerText: string) => {
      const cleanInner = innerText.trim();
      if (!cleanInner) return '';
      if (tagName.toLowerCase() === 'exp' || tagName.toLowerCase() === 'thought') {
        return `"${cleanInner}"`;
      }
      return cleanInner;
    }
  );

  processed = processed.replace(/<\/?[a-zA-ZÀ-ỹ_0-9-]+(?:\s+[^>]*)?>/g, '');

  return processed
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
