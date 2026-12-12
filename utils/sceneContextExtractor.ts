import { GameMessage, KnowledgeBase } from '../types';
import { CUSTOM_GENRE_VALUE } from '../constants';

export type SceneContextSource = 'turn_tag' | 'recent_turn_tag' | 'world_fallback' | 'none';

export interface SceneContextExtractionResult {
  sceneContextText: string;
  source: SceneContextSource;
}

const MAX_SCENE_CONTEXT_CHARS = 480;

function normalizeSceneSnippet(raw: string): string {
  const cleaned = (raw || '')
    .replace(/<\/?[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (cleaned.length > MAX_SCENE_CONTEXT_CHARS) {
    return `${cleaned.slice(0, MAX_SCENE_CONTEXT_CHARS).trim()}...`;
  }
  return cleaned;
}

/**
 * Trích xuất cơ học (0 API call) nội dung bên trong thẻ <bối cảnh>...</bối cảnh>
 * (hỗ trợ cả biến thể <bối_cảnh>, <boi_canh>, <scene_context>).
 */
export function extractSceneContextTag(rawText: string): string {
  if (!rawText) return '';

  const normalized = rawText.replace(/&lt;/g, '<').replace(/&gt;/g, '>');

  const closedRegex =
    /<\s*(?:bối[\s_-]*cảnh|boi[\s_-]*canh|scene[\s_-]*context)(?:\s+[^>]*)?>([\s\S]*?)<\/\s*(?:bối[\s_-]*cảnh|boi[\s_-]*canh|scene[\s_-]*context)\s*>/gi;

  let match: RegExpExecArray | null;
  let lastExtracted = '';
  while ((match = closedRegex.exec(normalized)) !== null) {
    const candidate = normalizeSceneSnippet(match[1]);
    if (candidate) {
      lastExtracted = candidate;
    }
  }
  if (lastExtracted) return lastExtracted;

  const unclosedRegex =
    /<\s*(?:bối[\s_-]*cảnh|boi[\s_-]*canh|scene[\s_-]*context)(?:\s+[^>]*)?>([\s\S]*?)(?=<(?:update_data|entity_tracking|flash_summary|choice|choices|system_analysis)\b|$)/gi;

  while ((match = unclosedRegex.exec(normalized)) !== null) {
    const candidate = normalizeSceneSnippet(match[1]);
    if (candidate) {
      lastExtracted = candidate;
    }
  }
  return lastExtracted;
}

function buildWorldFallbackContext(knowledgeBase?: KnowledgeBase): string {
  if (!knowledgeBase) return '';

  const parts: string[] = [];
  const wc = knowledgeBase.worldConfig;
  if (wc) {
    const effectiveGenre =
      wc.genre === CUSTOM_GENRE_VALUE && wc.customGenreName
        ? wc.customGenreName
        : wc.genre;
    if (effectiveGenre && effectiveGenre.trim()) {
      parts.push(`Thể loại: ${effectiveGenre.trim()}`);
    }
    if (wc.theme && wc.theme.trim()) {
      parts.push(`Chủ đề: ${wc.theme.trim()}`);
    }
    if (wc.settingDescription && wc.settingDescription.trim()) {
      const desc = wc.settingDescription.replace(/\s+/g, ' ').trim();
      parts.push(desc.length > 220 ? `${desc.slice(0, 220).trim()}...` : desc);
    }
  }

  if (knowledgeBase.currentLocationId && Array.isArray(knowledgeBase.discoveredLocations)) {
    const currentLoc = knowledgeBase.discoveredLocations.find(
      (loc) => loc && loc.id === knowledgeBase.currentLocationId
    );
    if (currentLoc?.name) {
      const locText = currentLoc.description
        ? `${currentLoc.name} (${currentLoc.description.replace(/\s+/g, ' ').trim().slice(0, 120)})`
        : currentLoc.name;
      parts.push(`Địa điểm hiện tại: ${locText}`);
    }
  }

  return normalizeSceneSnippet(parts.join(' | '));
}

/**
 * Quét cơ học hoàn toàn (0 API call) để lấy <bối cảnh> cho nút Minh hoạ:
 * 1) Ưu tiên thẻ <bối cảnh> nằm trong lượt truyện đang bấm Minh hoạ.
 * 2) Nếu lượt hiện tại chưa có thẻ, lùi về tìm thẻ <bối cảnh> gần nhất trong các lượt kể trước đó.
 * 3) Nếu vẫn chưa có (VD: file save cũ), tổng hợp ngắn gọn từ thiết lập thế giới & địa điểm hiện tại.
 */
export function extractSceneContextForIllustration(
  rawContent: string,
  recentMessages?: GameMessage[],
  knowledgeBase?: KnowledgeBase
): SceneContextExtractionResult {
  const directTag = extractSceneContextTag(rawContent);
  if (directTag) {
    return { sceneContextText: directTag, source: 'turn_tag' };
  }

  if (Array.isArray(recentMessages) && recentMessages.length > 0) {
    for (let i = recentMessages.length - 1; i >= 0; i--) {
      const msg = recentMessages[i];
      if (!msg || msg.type !== 'narration' || !msg.content) continue;
      const candidate = extractSceneContextTag(String(msg.content));
      if (candidate) {
        return { sceneContextText: candidate, source: 'recent_turn_tag' };
      }
    }
  }

  const worldFallback = buildWorldFallbackContext(knowledgeBase);
  if (worldFallback) {
    return { sceneContextText: worldFallback, source: 'world_fallback' };
  }

  return { sceneContextText: '', source: 'none' };
}
