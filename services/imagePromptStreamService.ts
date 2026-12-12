import { getAiClient } from './aiClient';
import { getApiSettings, getCurrentlyUsedApiKeyByCategory, rotationIndices } from './apiService';
import { apiRunningService } from './apiRunningService';
import { fallbackEventService } from './fallbackEventService';
import { fallbackPromptService } from './fallbackPromptService';
import { executeProtocolAwareStream } from './ai/apiProtocolRouter';
import {
  getModelChainForTask,
  setLastSuccessfulModel,
  createFallbackKeyRotator,
  isInvalidKeyError,
  isRateLimitError,
} from '../utils/modelFallback';
import { advanceModelAndKeyOnError, buildFailedChainSummary } from '../utils/standardFallbackHelper';
import { parseApiError } from '../utils/apiErrorParser';
import { removeTuongThanTag } from '../utils/xmlSanitizerUtils';
import { applyImagePromptThinkingConfig } from '../utils/thinkingLevelUtils';
import { AVAILABLE_MODELS, DEFAULT_API_CONFIG, DEFAULT_SAFETY_SETTINGS } from '../constants';
import { buildImageAuditPrompt } from '../prompts/imageAuditPrompt';
import { MANDATORY_AO_DAI_PROMPT, extractAoDaiWearerHints } from '../prompts/imagePanelRules';
import {
  maskPrompt,
  unmaskResponse,
  isAiRefusalText,
  isImageAuditOutputTruncated,
  buildPosixContinuationPrompt,
  mergePosixContinuation,
} from './ai/KernelPosixStreamWrapper';
import type { ApiConfig } from '../types';
import { apiKeyManager } from '../utils/apiKeyManager';

export interface ImagePromptStreamMetadata {
  apiKeyIndex: number;
  apiKeyLabel: string;
  model: string;
  duration: string;
  purpose: string;
  sourceLabel: string;
  callerFile: string;
}

export interface ImagePromptStreamCallbacks {
  onThinkingUpdate?: (thinkingText: string) => void;
  onPromptUpdate?: (imagePromptText: string) => void;
  onReset?: () => void;
  onMetadata?: (meta: ImagePromptStreamMetadata) => void;
}

export interface ParsedImageAuditOutput {
  thinkingText: string;
  imagePromptText: string;
}

export const TARGET_MIN_LATENT_PROMPT_LENGTH = 1200;
export const MAX_LATENT_PROMPT_LENGTH = 1600;
const IMAGE_CONTENT_NO_RESPONSE_TIMEOUT_MS = 50_000;

function createNoContent429Error(
  modelName: string
): Error & { status: number; code: number; isSimulated429: boolean } {
  const err = new Error(
    `[429 RESOURCE_EXHAUSTED] API phân tích nội dung (${modelName}) quá 50s không có nội dung gửi về — coi như lỗi 429.`
  ) as Error & { status: number; code: number; isSimulated429: boolean };
  err.status = 429;
  err.code = 429;
  err.isSimulated429 = true;
  return err;
}

function resolveSourceLabel(apiKeySource?: string): string {
  if (apiKeySource === 'system') return 'Key Hệ Thống';
  if (apiKeySource === 'proxy') return 'Proxy API';
  return 'Key Cá Nhân';
}

function getKeyPositionIndex(settings: any, currentApiKey: string): number {
  const allUserKeys = (settings.userApiKeys || []).filter((k: string) => k && k.trim() !== '');
  const pos = allUserKeys.indexOf(currentApiKey);
  if (pos !== -1) return pos + 1;
  return (rotationIndices.main ?? 0) + 1;
}

const AUDIT_BLOCK_REGEX = /<audit_log>[\s\S]*?<\/audit_log>/gi;
const UNCLOSED_AUDIT_REGEX = /<audit_log>[\s\S]*$/gi;
const BRACKET_AUDIT_REGEX = /\[(?:Words|Progress|Audit)\s*:[^\]]*?Status\s*:\s*(?:Insufficient|Sufficient)[^\]]*?\]/gi;

/**
 * Xoá toàn bộ các khối <audit_log>...</audit_log> (hoặc audit chưa đóng / dạng [Words:...|Status:...])
 * để lấy thuần nội dung mô tả tạo ảnh gửi sang Latent.moe.
 */
export function stripImagePromptAudits(text: string): string {
  if (!text) return '';
  return text
    .replace(AUDIT_BLOCK_REGEX, ' ')
    .replace(UNCLOSED_AUDIT_REGEX, ' ')
    .replace(BRACKET_AUDIT_REGEX, ' ')
    .replace(/<\/?audit_log[^>]*>/gi, ' ')
    .replace(/\s*\n+\s*/g, ', ')
    .replace(/,\s*,+/g, ', ')
    .replace(/\s*,?\s*\bBREAK\b\s*,?\s*/g, ' BREAK ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
}

export function getPurePromptStats(text: string): {
  words: number;
  estimatedTokens: number;
  cleanChars: number;
  auditCount: number;
} {
  const raw = text || '';
  const closedMatches = raw.match(AUDIT_BLOCK_REGEX) || [];
  const bracketMatches = raw.replace(AUDIT_BLOCK_REGEX, '').match(BRACKET_AUDIT_REGEX) || [];
  const hasUnclosed = /<audit_log>/i.test(raw.replace(AUDIT_BLOCK_REGEX, ''));
  const auditCount = closedMatches.length + bracketMatches.length + (hasUnclosed ? 1 : 0);

  const pure = stripImagePromptAudits(raw);
  const words = pure ? pure.split(/\s+/).filter(Boolean).length : 0;
  const estimatedTokens = pure ? Math.max(Math.round(words * 1.35), Math.ceil(pure.length / 4)) : 0;

  return {
    words,
    estimatedTokens,
    cleanChars: pure.length,
    auditCount,
  };
}

function normalizePureSegment(segment: string): string {
  return segment
    .replace(/\s*\n+\s*/g, ', ')
    .replace(/,\s*,+/g, ', ')
    .replace(/\s*,?\s*\bBREAK\b\s*,?\s*/g, ' BREAK ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
}

function cleanExtractedImagePrompt(text: string): string {
  if (!text) return '';
  const strippedOuter = text
    .replace(/<\/?image_prompt[^>]*>/gi, '')
    .replace(/<\/?thinking[^>]*>/gi, '')
    .replace(/<\/?tuong_than[^>]*>/gi, '')
    .replace(/^```[\w]*\n?/i, '')
    .replace(/```$/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();

  if (!/<audit_log>/i.test(strippedOuter)) {
    return normalizePureSegment(strippedOuter);
  }

  // Giữ nguyên các khối <audit_log> trên dòng riêng để người dùng kiểm tra, chỉ chuẩn hoá đoạn mô tả ảnh xung quanh
  const parts: string[] = [];
  const tokenRegex = /(<audit_log>[\s\S]*?<\/audit_log>|<audit_log>[\s\S]*$)/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(strippedOuter)) !== null) {
    const before = normalizePureSegment(strippedOuter.slice(lastIdx, match.index));
    if (before) parts.push(before);
    parts.push(match[0].trim());
    lastIdx = match.index + match[0].length;
  }

  const tail = normalizePureSegment(strippedOuter.slice(lastIdx));
  if (tail) parts.push(tail);

  return parts.join('\n').trim();
}

/**
 * Tách phần thảo luận <thinking> của các thanh tra nội dung ảnh và phần <image_prompt> sạch.
 */
export function parseImageAuditResponse(rawText: string, isFinal: boolean = false): ParsedImageAuditOutput {
  const cleaned = removeTuongThanTag(rawText || '').trim();
  if (!cleaned) {
    return { thinkingText: '', imagePromptText: '' };
  }

  let thinkingText = '';
  let imagePromptText = '';

  const thinkingStart = cleaned.search(/<thinking>/i);
  const thinkingEndMatch = cleaned.match(/<\/thinking>/i);
  const imagePromptStart = cleaned.search(/<image_prompt>/i);
  const imagePromptEndMatch = cleaned.match(/<\/image_prompt>/i);

  if (thinkingStart !== -1) {
    const startOffset = thinkingStart + '<thinking>'.length;
    if (thinkingEndMatch && thinkingEndMatch.index !== undefined && thinkingEndMatch.index >= startOffset) {
      thinkingText = cleaned.slice(startOffset, thinkingEndMatch.index).trim();
    } else if (imagePromptStart !== -1 && imagePromptStart > startOffset) {
      thinkingText = cleaned.slice(startOffset, imagePromptStart).trim();
    } else {
      thinkingText = cleaned.slice(startOffset).trim();
    }
  }

  if (imagePromptStart !== -1) {
    const promptOffset = imagePromptStart + '<image_prompt>'.length;
    if (imagePromptEndMatch && imagePromptEndMatch.index !== undefined && imagePromptEndMatch.index >= promptOffset) {
      imagePromptText = cleanExtractedImagePrompt(cleaned.slice(promptOffset, imagePromptEndMatch.index));
    } else {
      imagePromptText = cleanExtractedImagePrompt(cleaned.slice(promptOffset));
    }
  } else if (isFinal) {
    if (thinkingEndMatch && thinkingEndMatch.index !== undefined) {
      const afterThinking = cleaned.slice(thinkingEndMatch.index + '</thinking>'.length);
      imagePromptText = cleanExtractedImagePrompt(afterThinking);
    } else if (thinkingStart === -1) {
      imagePromptText = cleanExtractedImagePrompt(cleaned);
    }
  }

  return { thinkingText, imagePromptText };
}

/**
 * Chỉ tiêm mô tả áo dài chuẩn MANDATORY_AO_DAI_PROMPT khi nội dung input quét thấy có "áo dài",
 * đồng thời giữ nguyên định danh nhân vật đang mặc bộ trang phục đó.
 */
export function ensureAoDaiPromptApplied(
  imagePromptText: string,
  userRequest: string,
  characterAppearancesContext?: string,
  options?: { allowPromptOnlyFallback?: boolean }
): string {
  const cleanPrompt = (imagePromptText || '').trim();
  if (!cleanPrompt) return cleanPrompt;

  // Nếu đã có nguyên văn cụm mô tả áo dài chuẩn thì giữ nguyên, không lặp lại
  if (
    /plain pure white satin Vietnamese Ao Dai over matching white satin wide-leg palazzo trousers/i.test(
      cleanPrompt
    )
  ) {
    return cleanPrompt;
  }

  const aoDaiPhraseRegex =
    /(?:(?:wearing|dressed\s+in|in)\s+(?:a|an)\s+)?(?:(?:traditional|pure\s+white|plain|smooth|solid-color|white|silk|satin|vietnamese|sheer|flowing|fitted|tailored)\s+){0,6}(?:vietnamese\s+)?(?:ao\s*dai|áo\s*dài)\b(?:\s*(?:and|,)\s*(?:matching\s+)?(?:white\s+)?(?:silk\s+)?(?:wide-leg\s+)?trousers)?/i;

  const promptMentionsAoDai = aoDaiPhraseRegex.test(cleanPrompt);
  const inputText = userRequest || '';
  const inputMentionsAoDai = /áo\s*dài|ao\s*dai/i.test(inputText);

  // Chỉ tiêm hướng dẫn/mẫu áo dài nếu nội dung input thực sự quét thấy có "áo dài"
  // (hoặc trường hợp người dùng tự gõ trực tiếp "ao dai" vào ô prompt khi input gốc để trống).
  if (!inputMentionsAoDai) {
    if (options?.allowPromptOnlyFallback && !inputText.trim() && promptMentionsAoDai) {
      return cleanPrompt.replace(aoDaiPhraseRegex, MANDATORY_AO_DAI_PROMPT);
    }
    return cleanPrompt;
  }

  const isExplicitlyStrippedOrNude =
    /\b(completely nude|naked|no clothes)\b/i.test(cleanPrompt) &&
    !promptMentionsAoDai &&
    !/(?:mặc|khoác|bộ|chiếc|tà)\s+áo\s*dài/i.test(inputText);

  const inputExplicitlyUndressed =
    /(?:cởi\s*(?:bỏ|hết|sạch)?\s*áo\s*dài|lột\s*(?:bỏ|hết)?\s*áo\s*dài|không\s*mặc\s*áo\s*dài|trần\s*truồng|trần\s*trụi\s*hoàn\s*toàn|khỏa\s*thân\s*hoàn\s*toàn)/i.test(
      inputText
    ) && !/(?:mặc|đang\s*mặc|khoác)\s+áo\s*dài/i.test(inputText);

  if (isExplicitlyStrippedOrNude || inputExplicitlyUndressed) {
    return cleanPrompt;
  }

  if (promptMentionsAoDai) {
    return cleanPrompt.replace(aoDaiPhraseRegex, MANDATORY_AO_DAI_PROMPT);
  }

  // Nếu AI dịch nhầm áo dài thành qipao/cheongsam/china dress -> thay thế trực tiếp
  const wrongChineseDressRegex =
    /(?:(?:wearing|dressed\s+in|in)\s+(?:a|an)\s+)?(?:(?:traditional|white|silk|satin|thigh-slit)\s+){0,4}(?:qipao|cheongsam|china\s+dress)\b/i;
  if (wrongChineseDressRegex.test(cleanPrompt)) {
    return cleanPrompt.replace(wrongChineseDressRegex, MANDATORY_AO_DAI_PROMPT);
  }

  const aoDaiHints = extractAoDaiWearerHints(inputText, characterAppearancesContext);
  const firstNamedWearer = aoDaiHints.detectedWearers.find(
    (w) => w && !w.startsWith('Nhân vật nữ (')
  );
  const aoDaiClause = firstNamedWearer
    ? `${firstNamedWearer} wearing ${MANDATORY_AO_DAI_PROMPT.replace(/^a Vietnamese woman\b[^,]*,?\s*wearing\s+/i, '')}`
    : MANDATORY_AO_DAI_PROMPT;

  if (/\bleft\s*panel\s*,/i.test(cleanPrompt)) {
    return cleanPrompt.replace(/\bleft\s*panel\s*,/i, `left panel, ${aoDaiClause},`);
  }

  return `${aoDaiClause}, ${cleanPrompt}`;
}

/**
 * Tự động điền Từ khoá tăng chất lượng vào đầu prompt tạo ảnh (giữ nguyên toàn bộ 1700+ tokens & audit để xem/chỉnh sửa trong modal).
 */
export function buildFinalImagePrompt(qualityTags: string, aiPrompt: string): string {
  const cleanQuality = (qualityTags || '')
    .trim()
    .replace(/^[,\s]+|[,\s]+$/g, '');
  const cleanPrompt = (aiPrompt || '')
    .trim()
    .replace(/^[,\s]+|[,\s]+$/g, '');

  if (!cleanQuality) {
    return cleanPrompt;
  }
  if (!cleanPrompt) {
    return cleanQuality;
  }

  const normalizedLowerPrompt = cleanPrompt.toLowerCase();
  const normalizedLowerQuality = cleanQuality.toLowerCase();
  return normalizedLowerPrompt.startsWith(normalizedLowerQuality)
    ? cleanPrompt
    : `${cleanQuality}, ${cleanPrompt}`;
}

/**
 * Chuẩn bị prompt thuần gửi sang Latent.moe:
 * - Xoá toàn bộ các audit (<audit_log>...) khỏi prompt (nếu có)
 * - Gắn Từ khoá tăng chất lượng vào đầu prompt
 * - Bảo đảm tuân thủ giới hạn độ dài gửi lên Latent.moe (mục tiêu 1200–1600, tối đa cứng 1600 ký tự) theo ranh giới dấu phẩy.
 */
export function buildLatentMoeSendPrompt(
  qualityTags: string,
  promptWithPossibleAudits: string,
  maxLength: number = MAX_LATENT_PROMPT_LENGTH,
  aoDaiContext?: {
    userRequest?: string;
    characterAppearancesContext?: string;
  }
): {
  finalPrompt: string;
  removedAuditCount: number;
  wasTruncated: boolean;
  cleanLengthBeforeClip: number;
  droppedPanelWarning?: string;
} {
  const stats = getPurePromptStats(promptWithPossibleAudits);
  const pureBody = ensureAoDaiPromptApplied(
    stripImagePromptAudits(promptWithPossibleAudits),
    aoDaiContext?.userRequest ?? '',
    aoDaiContext?.characterAppearancesContext,
    { allowPromptOnlyFallback: aoDaiContext?.userRequest === undefined || !aoDaiContext.userRequest.trim() }
  );
  const cleanQuality = (qualityTags || '')
    .trim()
    .replace(/^[,\s]+|[,\s]+$/g, '');

  let combined = '';
  if (!cleanQuality) {
    combined = pureBody;
  } else if (!pureBody) {
    combined = cleanQuality;
  } else if (pureBody.toLowerCase().startsWith(cleanQuality.toLowerCase())) {
    combined = pureBody;
  } else {
    combined = `${cleanQuality}, ${pureBody}`;
  }

  combined = combined
    .replace(/,\s*,+/g, ', ')
    .replace(/\s*,?\s*\bBREAK\b\s*,?\s*/g, ' BREAK ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();

  const cleanLengthBeforeClip = combined.length;
  if (combined.length <= maxLength) {
    return {
      finalPrompt: combined,
      removedAuditCount: stats.auditCount,
      wasTruncated: false,
      cleanLengthBeforeClip,
    };
  }

  const clipped = combined.slice(0, maxLength);
  const lastComma = clipped.lastIndexOf(',');
  const lastBreak = clipped.lastIndexOf(' BREAK ');
  const safeCutIdx = Math.max(lastComma, lastBreak);
  const finalPrompt =
    safeCutIdx > cleanQuality.length + 10
      ? clipped.slice(0, safeCutIdx).trim()
      : clipped.trim();

  const clippedTail = combined.slice(finalPrompt.length);
  const lostPanels: string[] = [];
  if (/\bmiddle\s*panel\b/i.test(clippedTail) && !/\bmiddle\s*panel\b/i.test(finalPrompt)) {
    lostPanels.push('middle panel');
  }
  if (/\bright\s*panel\b/i.test(clippedTail) && !/\bright\s*panel\b/i.test(finalPrompt)) {
    lostPanels.push('right panel');
  }
  const droppedPanelWarning =
    lostPanels.length > 0
      ? `Prompt vượt ${maxLength} ký tự nên đã bị cắt mất phần ${lostPanels.join(' & ')}!`
      : undefined;

  return {
    finalPrompt,
    removedAuditCount: stats.auditCount,
    wasTruncated: true,
    cleanLengthBeforeClip,
    droppedPanelWarning,
  };
}

function buildContentsForImageAudit(prompt: string): any[] {
  return [{ role: 'user', parts: [{ text: prompt }] }];
}

function isSafetyOrRefusalStreamError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('content_filter') ||
    msg.includes('safety') ||
    msg.includes('prohibited_content') ||
    msg.includes('blocklist') ||
    msg.includes('bộ lọc an toàn') ||
    msg.includes('từ chối phản hồi')
  );
}

interface GuardedAuditStreamParams {
  ai: any;
  modelName: string;
  settings: any;
  apiKeyToUse: string;
  attemptSignal: AbortSignal;
  parentSignal?: AbortSignal;
  isTimedOut: () => boolean;
  onFirstContent: () => void;
  purpose: string;
  callerFile: string;
  finalPromptToSend: string;
  activePromptToSend: string;
  thinkingLevel?: string;
  useObfuscation: boolean;
  callbacks?: ImagePromptStreamCallbacks;
  onReasoningChunk: (text: string) => void;
  getReasoningText: () => string;
}

async function runPosixGuardedImageAuditStream(params: GuardedAuditStreamParams): Promise<string> {
  const {
    ai,
    modelName,
    settings,
    apiKeyToUse,
    attemptSignal,
    parentSignal,
    isTimedOut,
    onFirstContent,
    purpose,
    callerFile,
    finalPromptToSend,
    activePromptToSend,
    thinkingLevel,
    useObfuscation,
    callbacks,
    onReasoningChunk,
    getReasoningText,
  } = params;

  const baseConfig: Record<string, any> = {
    safetySettings: useObfuscation
      ? DEFAULT_SAFETY_SETTINGS
      : settings.safetySettings || DEFAULT_SAFETY_SETTINGS,
    maxOutputTokens: settings.maxOutputTokens || DEFAULT_API_CONFIG.maxOutputTokens || 52000,
  };
  const requestConfig = applyImagePromptThinkingConfig(
    modelName,
    baseConfig,
    settings,
    thinkingLevel
  );
  const hasConfig = Object.keys(requestConfig).length > 0;

  let mergedText = '';

  const consumeSingleStream = async (
    promptPayload: string,
    appendToMerged: boolean,
    streamPurpose: string
  ): Promise<{ text: string; finishReason: string | null }> => {
    const result = await executeProtocolAwareStream({
      ai,
      modelName,
      contents: buildContentsForImageAudit(promptPayload),
      config: hasConfig ? requestConfig : undefined,
      settings,
      category: 'main',
      apiKeyOverride: apiKeyToUse,
      signal: attemptSignal,
      timeoutMs: IMAGE_CONTENT_NO_RESPONSE_TIMEOUT_MS,
      purpose: streamPurpose,
      callerFile,
    });

    let attemptRaw = '';
    let lastFinishReason: string | null = null;

    for await (const chunk of result) {
      if (parentSignal?.aborted) {
        throw new Error('Đã hủy tiến trình thẩm định prompt ảnh.');
      }
      if (isTimedOut() || attemptSignal.aborted) {
        throw createNoContent429Error(modelName);
      }

      const candidate = chunk?.candidates?.[0];
      if (typeof candidate?.finishReason === 'string' && candidate.finishReason) {
        lastFinishReason = candidate.finishReason;
      }

      const chunkParts = candidate?.content?.parts;
      if (Array.isArray(chunkParts)) {
        for (const p of chunkParts) {
          if (p?.thought && typeof p?.text === 'string' && p.text) {
            onReasoningChunk(p.text);
          }
        }
      }

      const chunkText = removeTuongThanTag(chunk?.text || '');
      if (chunkText) {
        attemptRaw += chunkText;
        if (attemptRaw.trim().length > 0) {
          onFirstContent();
        }
        const liveUnmasked = useObfuscation
          ? unmaskResponse(attemptRaw, { isStreaming: true })
          : attemptRaw;
        const liveCombined = appendToMerged
          ? mergePosixContinuation(mergedText, liveUnmasked)
          : liveUnmasked;
        const parsedLive = parseImageAuditResponse(liveCombined, false);
        if (parsedLive.thinkingText) {
          callbacks?.onThinkingUpdate?.(parsedLive.thinkingText);
        }
        if (parsedLive.imagePromptText) {
          callbacks?.onPromptUpdate?.(parsedLive.imagePromptText);
        }
      }
    }

    const cleanedRaw = removeTuongThanTag(attemptRaw);
    const unmaskedFinal = useObfuscation
      ? unmaskResponse(cleanedRaw, { isStreaming: false })
      : cleanedRaw;
    return { text: unmaskedFinal, finishReason: lastFinishReason };
  };

  let lastFinishReason: string | null = null;

  try {
    const primaryRes = await consumeSingleStream(activePromptToSend, false, purpose);
    mergedText = primaryRes.text;
    lastFinishReason = primaryRes.finishReason;
  } catch (primaryErr: any) {
    if (
      useObfuscation &&
      !parentSignal?.aborted &&
      !isTimedOut() &&
      isSafetyOrRefusalStreamError(primaryErr)
    ) {
      console.warn(
        `[Kernel POSIX Stream] ${modelName} gặp chặn/từ chối (${primaryErr?.message || primaryErr}). Thử nâng cấp chế độ Strict Isolation...`
      );
      callbacks?.onReset?.();
      const strictPrompt = maskPrompt(finalPromptToSend, {
        mode: 'user',
        escalationLevel: 'strict',
      });
      const strictRes = await consumeSingleStream(
        strictPrompt,
        false,
        `${purpose} [POSIX Strict]`
      );
      mergedText = strictRes.text;
      lastFinishReason = strictRes.finishReason;
    } else {
      throw primaryErr;
    }
  }

  // Nếu model từ chối mềm bằng văn bản thay vì sinh thẻ -> thử 1 lượt Strict POSIX Isolation
  if (useObfuscation && isAiRefusalText(mergedText) && !parentSignal?.aborted && !isTimedOut()) {
    console.warn(
      `[Kernel POSIX Stream] Phát hiện AI từ chối mềm trên ${modelName}. Thử nâng cấp Strict Isolation...`
    );
    callbacks?.onReset?.();
    const strictPrompt = maskPrompt(finalPromptToSend, {
      mode: 'user',
      escalationLevel: 'strict',
    });
    const strictRes = await consumeSingleStream(
      strictPrompt,
      false,
      `${purpose} [POSIX Strict]`
    );
    mergedText = strictRes.text;
    lastFinishReason = strictRes.finishReason;
  }

  if (isAiRefusalText(mergedText)) {
    throw new Error(
      `AI từ chối phản hồi nội dung (${modelName}): "${mergedText.slice(0, 140)}"`
    );
  }

  // Nếu bị cắt cụt giữa chừng (chưa đóng </thinking> hoặc </image_prompt>) -> tự động nối tiếp qua POSIX Ring-Buffer Resume
  if (
    useObfuscation &&
    !parentSignal?.aborted &&
    !isTimedOut() &&
    mergedText.trim().length > 40 &&
    isImageAuditOutputTruncated(mergedText, lastFinishReason)
  ) {
    console.warn(
      `[Kernel POSIX Stream] Phát hiện phản hồi bị cắt cụt trên ${modelName} (finishReason: ${lastFinishReason || 'abrupt'}). Kích hoạt nối tiếp Ring-Buffer Resume...`
    );
    try {
      const resumePrompt = buildPosixContinuationPrompt(finalPromptToSend, mergedText);
      const contRes = await consumeSingleStream(
        resumePrompt,
        true,
        `${purpose} [POSIX Resume]`
      );
      if (contRes.text && !isAiRefusalText(contRes.text)) {
        mergedText = mergePosixContinuation(mergedText, contRes.text);
        const parsedAfterMerge = parseImageAuditResponse(mergedText, true);
        if (parsedAfterMerge.thinkingText) {
          callbacks?.onThinkingUpdate?.(parsedAfterMerge.thinkingText);
        }
        if (parsedAfterMerge.imagePromptText) {
          callbacks?.onPromptUpdate?.(parsedAfterMerge.imagePromptText);
        }
      }
    } catch (resumeErr: any) {
      console.warn(
        `[Kernel POSIX Stream] Nối tiếp Ring-Buffer Resume không thành công trên ${modelName}:`,
        resumeErr?.message || resumeErr
      );
    }
  }

  const finalParsed = parseImageAuditResponse(mergedText, true);
  if (!finalParsed.imagePromptText) {
    const reasoningText = getReasoningText();
    const emptyErr: any = new Error(
      reasoningText
        ? `AI chưa xuất thẻ <image_prompt> (chỉ nhận được ${reasoningText.length} ký tự suy nghĩ).`
        : 'AI không trả về nội dung <image_prompt> hợp lệ.'
    );
    if (reasoningText) {
      emptyErr.reasoningPreview = reasoningText;
    }
    throw emptyErr;
  }

  return mergedText;
}

/**
 * Tạo prompt ảnh sử dụng đúng cơ chế tạo lời kể ở giao diện chính (streamNextTurn):
 * - Chuỗi model động 'main' + Key xoay tua + định tuyến /v1 & /v1beta
 * - applyThinkingConfig + apiRunningService + Timeout + Fallback chain
 * - Chỉ gửi Quy trình thẩm định nội dung ảnh + Luật NSFW (tuyệt đối không tiêm dữ liệu RPG hay role: 'model' prefill).
 */
export async function streamImagePromptWithNarrativeEngine(
  userRequest: string,
  customModelOverride?: string,
  callbacks?: ImagePromptStreamCallbacks,
  signal?: AbortSignal,
  styleOptions?: {
    qualityTags?: string;
    advisorStyleNote?: string;
    characterAppearancesContext?: string;
    sceneContext?: string;
    thinkingLevel?: string;
    apiSettingsOverride?: ApiConfig;
  }
): Promise<{
  thinkingText: string;
  imagePromptText: string;
  rawText: string;
  metadata?: ImagePromptStreamMetadata;
}> {
  const startTime = Date.now();
  const isOverridden = Boolean(styleOptions?.apiSettingsOverride);
  const settings = styleOptions?.apiSettingsOverride || getApiSettings();
  const sourceLabel = resolveSourceLabel(settings.apiKeySource);
  const purpose = 'Thẩm định nội dung ảnh & tạo prompt Latent.moe';
  const callerFile = 'services/imagePromptStreamService.ts';

  let primaryApiKey = '';
  if (settings.apiKeySource === 'system') {
    primaryApiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || 'system-proxy-key';
  } else if (settings.apiKeySource === 'proxy') {
    primaryApiKey = settings.proxyKey || 'dummy-key';
  } else if (isOverridden) {
    const validKeys = apiKeyManager.filterValidKeys(settings.userApiKeys || []);
    if (validKeys.length === 0) {
      throw new Error('Chưa có API Key Cá Nhân hợp lệ.');
    }
    const rotIdx = Math.max(0, rotationIndices.main ?? 0);
    primaryApiKey = validKeys[rotIdx % validKeys.length];
  } else {
    primaryApiKey = getCurrentlyUsedApiKeyByCategory('main') || '';
    if (!primaryApiKey) {
      throw new Error('Chưa có API Key hợp lệ.');
    }
  }

  const finalPromptToSend = buildImageAuditPrompt(
    userRequest,
    styleOptions?.qualityTags,
    styleOptions?.advisorStyleNote,
    styleOptions?.characterAppearancesContext,
    styleOptions?.sceneContext
  );
  const useObfuscation = !!settings.kernelPosixObfuscation;
  const activePromptToSend = useObfuscation ? maskPrompt(finalPromptToSend) : finalPromptToSend;
  const modelChain = getModelChainForTask('main', settings, customModelOverride || undefined);
  if (!modelChain || modelChain.length === 0) {
    throw new Error('Không có model nào khả dụng trong chuỗi fallback.');
  }

  const keyRotator = createFallbackKeyRotator(settings, primaryApiKey);
  const isProxy = settings.apiKeySource === 'proxy';
  let lastError: any = null;
  let fullText = '';
  let attemptCount = 0;
  let capturedMetadata: ImagePromptStreamMetadata | undefined;

  for (let i = 0; i < modelChain.length; i++) {
    const currentModel = modelChain[i];
    if (signal?.aborted) {
      throw new Error('Đã hủy tiến trình thẩm định prompt ảnh.');
    }

    const keyInfo = keyRotator.getCurrentKey();
    if (!keyInfo) {
      break;
    }

    const { apiKey: apiKeyToUse, apiKeyLabel: apiKeyLabelToUse } = keyInfo;
    const ai = getAiClient(settings, apiKeyToUse, 'main');
    const contents = buildContentsForImageAudit(activePromptToSend);

    fullText = '';
    const requestPayloadStr = JSON.stringify(contents, null, 2);
    const currentTaskId = apiRunningService.start(currentModel, apiKeyLabelToUse, purpose, requestPayloadStr);
    let debugReasoningText = '';

    const attemptController = new AbortController();
    let timedOut429 = false;
    const onParentAbort = () => attemptController.abort();
    if (signal) {
      if (signal.aborted) {
        attemptController.abort();
      } else {
        signal.addEventListener('abort', onParentAbort, { once: true });
      }
    }

    let contentTimeoutId: ReturnType<typeof setTimeout> | null = null;
    const clearContentTimeout = () => {
      if (contentTimeoutId) {
        clearTimeout(contentTimeoutId);
        contentTimeoutId = null;
      }
    };

    try {
      if (attemptCount > 0) {
        callbacks?.onReset?.();
      }
      attemptCount++;

      const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
      const keyIndex = getKeyPositionIndex(settings, apiKeyToUse);
      console.log(
        `[API CALL INFO] Nguồn: ${sourceLabel} | api key #${keyIndex} (${apiKeyLabelToUse}) : ${currentModel} : ${elapsedSeconds} : ${purpose}${useObfuscation ? ' [Kernel POSIX Stream]' : ''} : ${callerFile}`
      );

      const timeoutPromise = new Promise<never>((_, reject) => {
        contentTimeoutId = setTimeout(() => {
          timedOut429 = true;
          attemptController.abort();
          reject(createNoContent429Error(currentModel));
        }, IMAGE_CONTENT_NO_RESPONSE_TIMEOUT_MS);
      });

      const streamPromise = runPosixGuardedImageAuditStream({
        ai,
        modelName: currentModel,
        settings,
        apiKeyToUse,
        attemptSignal: attemptController.signal,
        parentSignal: signal,
        isTimedOut: () => timedOut429,
        onFirstContent: clearContentTimeout,
        purpose,
        callerFile,
        finalPromptToSend,
        activePromptToSend,
        thinkingLevel: styleOptions?.thinkingLevel,
        useObfuscation,
        callbacks,
        onReasoningChunk: (text) => {
          if (debugReasoningText.length < 2000) {
            debugReasoningText += text.slice(0, 2000 - debugReasoningText.length);
          }
        },
        getReasoningText: () => debugReasoningText,
      }).then((completedText) => {
        fullText = completedText;
        return completedText;
      });

      await Promise.race([streamPromise, timeoutPromise]);
      clearContentTimeout();
      apiRunningService.stop(currentTaskId, fullText);
      fallbackEventService.stop();
      setLastSuccessfulModel('main', currentModel);
      keyRotator.onSuccess(apiKeyToUse);

      const finalDuration = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
      const finalKeyIndex = getKeyPositionIndex(settings, apiKeyToUse);
      capturedMetadata = {
        apiKeyIndex: finalKeyIndex,
        apiKeyLabel: apiKeyLabelToUse,
        model: currentModel,
        duration: finalDuration,
        purpose,
        sourceLabel,
        callerFile,
      };
      callbacks?.onMetadata?.(capturedMetadata);
      lastError = null;
      break;
    } catch (error: any) {
      clearContentTimeout();
      const effectiveError =
        timedOut429 && !signal?.aborted ? createNoContent429Error(currentModel) : error;

      apiRunningService.stop(currentTaskId, `Lỗi: ${effectiveError?.message || effectiveError}`);
      lastError = effectiveError;

      if (
        signal?.aborted ||
        (!timedOut429 &&
          (effectiveError?.message === 'AbortError' || effectiveError?.message?.includes('Đã hủy')))
      ) {
        break;
      }

      const is400 = isInvalidKeyError(effectiveError);
      const is429 = isRateLimitError(effectiveError);

      const { shouldStopChain } = await advanceModelAndKeyOnError({
        error: effectiveError,
        currentModel,
        nextModel: modelChain[i + 1],
        modelIndex: i,
        totalModels: modelChain.length,
        activeKey: apiKeyToUse,
        keyRotator,
        is400,
        is429,
        signal,
        onResetStream: callbacks?.onReset,
        throttle429Ms: 2500,
        logPrefix: '[Image Prompt Narrative Stream]',
      });

      if (shouldStopChain) {
        break;
      }
    } finally {
      clearContentTimeout();
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  if (lastError && lastError.message !== 'AbortError' && !signal?.aborted) {
    fallbackEventService.stop();
    let promptAttemptsManual = 0;

    while (promptAttemptsManual < 3) {
      promptAttemptsManual++;
      const availableList =
        settings.availableModels && settings.availableModels.length > 0
          ? settings.availableModels
          : AVAILABLE_MODELS.map((m) => m.id);

      const parsedErr = parseApiError(lastError, modelChain[modelChain.length - 1] || modelChain[0]);
      const selectedModel = await fallbackPromptService.requestModelSelection(
        parsedErr,
        availableList,
        buildFailedChainSummary(modelChain)
      );

      if (!selectedModel) break;

      let manualApiKey = '';
      if (isProxy) {
        manualApiKey = settings.proxyKey || 'dummy-key';
      } else if (settings.apiKeySource === 'system') {
        manualApiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || 'system-proxy-key';
      } else if (isOverridden) {
        const validKeys = apiKeyManager.filterValidKeys(settings.userApiKeys || []);
        manualApiKey = validKeys[0] || '';
      } else {
        manualApiKey = getCurrentlyUsedApiKeyByCategory('main') || '';
      }
      const manualApiKeyLabel = isProxy
        ? 'Proxy API'
        : settings.apiKeySource === 'system'
          ? 'Key Hệ Thống'
          : 'Manual Selection';
      const manualAi = getAiClient(settings, manualApiKey, 'main');
      const manualTaskId = apiRunningService.start(selectedModel, manualApiKeyLabel, purpose, 'Manual Retry');

      const retryController = new AbortController();
      let retryTimedOut429 = false;
      const onRetryParentAbort = () => retryController.abort();
      if (signal) {
        if (signal.aborted) {
          retryController.abort();
        } else {
          signal.addEventListener('abort', onRetryParentAbort, { once: true });
        }
      }

      let retryTimeoutId: ReturnType<typeof setTimeout> | null = null;
      const clearRetryTimeout = () => {
        if (retryTimeoutId) {
          clearTimeout(retryTimeoutId);
          retryTimeoutId = null;
        }
      };

      try {
        callbacks?.onReset?.();
        let retryDebugReasoningText = '';

        const retryTimeoutPromise = new Promise<never>((_, reject) => {
          retryTimeoutId = setTimeout(() => {
            retryTimedOut429 = true;
            retryController.abort();
            reject(createNoContent429Error(selectedModel));
          }, IMAGE_CONTENT_NO_RESPONSE_TIMEOUT_MS);
        });

        const retryStreamPromise = runPosixGuardedImageAuditStream({
          ai: manualAi,
          modelName: selectedModel,
          settings,
          apiKeyToUse: manualApiKey,
          attemptSignal: retryController.signal,
          parentSignal: signal,
          isTimedOut: () => retryTimedOut429,
          onFirstContent: clearRetryTimeout,
          purpose: `${purpose} (Manual Retry)`,
          callerFile,
          finalPromptToSend,
          activePromptToSend,
          thinkingLevel: styleOptions?.thinkingLevel,
          useObfuscation,
          callbacks,
          onReasoningChunk: (text) => {
            if (retryDebugReasoningText.length < 2000) {
              retryDebugReasoningText += text.slice(0, 2000 - retryDebugReasoningText.length);
            }
          },
          getReasoningText: () => retryDebugReasoningText,
        }).then((completedText) => {
          fullText = completedText;
          return completedText;
        });

        await Promise.race([retryStreamPromise, retryTimeoutPromise]);
        clearRetryTimeout();

        apiRunningService.stop(manualTaskId, fullText);
        fallbackEventService.stop();
        const manualDuration = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
        const manualKeyIndex = getKeyPositionIndex(settings, manualApiKey);
        capturedMetadata = {
          apiKeyIndex: manualKeyIndex,
          apiKeyLabel: manualApiKeyLabel,
          model: selectedModel,
          duration: manualDuration,
          purpose: `${purpose} (Manual Retry)`,
          sourceLabel,
          callerFile,
        };
        callbacks?.onMetadata?.(capturedMetadata);
        lastError = null;
        break;
      } catch (retryErr: any) {
        clearRetryTimeout();
        const effectiveRetryErr =
          retryTimedOut429 && !signal?.aborted ? createNoContent429Error(selectedModel) : retryErr;
        if (isRateLimitError(effectiveRetryErr)) {
          keyRotator.onError(manualApiKey, false, true);
        }
        lastError = effectiveRetryErr;
        apiRunningService.stop(manualTaskId, `Lỗi thử lại: ${effectiveRetryErr?.message || effectiveRetryErr}`);
        if (signal?.aborted) {
          break;
        }
      } finally {
        clearRetryTimeout();
        signal?.removeEventListener('abort', onRetryParentAbort);
      }
    }
  }

  if (lastError) {
    throw lastError;
  }

  const finalParsed = parseImageAuditResponse(fullText, true);
  const enforcedImagePromptText = ensureAoDaiPromptApplied(
    finalParsed.imagePromptText,
    userRequest,
    styleOptions?.characterAppearancesContext
  );
  if (enforcedImagePromptText && enforcedImagePromptText !== finalParsed.imagePromptText) {
    callbacks?.onPromptUpdate?.(enforcedImagePromptText);
  }

  return {
    thinkingText: finalParsed.thinkingText,
    imagePromptText: enforcedImagePromptText,
    rawText: fullText,
    metadata: capturedMetadata,
  };
}
