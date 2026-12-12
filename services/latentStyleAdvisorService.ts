import { ProcessedFile } from './fileProcessorService';
import { executeSharedUnary, SharedExecutionMetadata } from './ai/sharedStreamEngine';
import { buildLatentStyleAdvisorPrompt } from '../prompts/latentStyleAdvisorPrompt';
import { removeTuongThanTag } from '../utils/xmlSanitizerUtils';
import type { ApiConfig } from '../types';

export interface StyleAdvisorInput {
  userInstruction: string;
  files: ProcessedFile[];
  currentQualityTags: string;
  currentNegativePrompt: string;
  selectedModel?: string;
  thinkingLevel?: string;
  apiSettingsOverride?: ApiConfig;
  signal?: AbortSignal;
}

export interface StyleAdvisorResult {
  qualityTags: string;
  negativePrompt: string;
  styleSummary: string;
  metadata?: SharedExecutionMetadata;
}

const MAX_TXT_CHARS_PER_FILE = 12000;
const MAX_TOTAL_TXT_CHARS = 24000;
const MAX_NEGATIVE_PROMPT_CHARS = 1950;

function normalizeCommaSeparatedTags(raw: string): string {
  return (raw || '')
    .replace(/\s*\n+\s*/g, ', ')
    .replace(/,\s*,+/g, ', ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim();
}

function clipByCommaBoundary(text: string, maxLength: number): string {
  const normalized = normalizeCommaSeparatedTags(text);
  if (normalized.length <= maxLength) return normalized;
  const clipped = normalized.slice(0, maxLength);
  const lastComma = clipped.lastIndexOf(',');
  return lastComma > 50 ? clipped.slice(0, lastComma).trim() : clipped.trim();
}

function parseAdvisorJsonResponse(rawText: string): {
  qualityTags: string;
  negativePrompt: string;
  styleSummary: string;
} {
  const cleaned = removeTuongThanTag(rawText || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  let parsed: any = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Cố Vấn Hỗ Trợ không trả về dữ liệu JSON hợp lệ.');
  }

  const qualityTags = normalizeCommaSeparatedTags(String(parsed.qualityTags || ''));
  const negativePrompt = clipByCommaBoundary(
    String(parsed.negativePrompt || ''),
    MAX_NEGATIVE_PROMPT_CHARS
  );
  const styleSummary = String(parsed.styleSummary || '').trim();

  if (!qualityTags && !negativePrompt) {
    throw new Error('Kết quả phân tích từ Cố Vấn Hỗ Trợ đang bị trống.');
  }

  return {
    qualityTags: qualityTags ? `${qualityTags},` : '',
    negativePrompt,
    styleSummary:
      styleSummary || 'Đã phân tích tài liệu tham khảo và cập nhật bộ từ khóa phong cách mới.',
  };
}

/**
 * Gọi AI theo chuỗi model động ('main') qua executeSharedUnary để phân tích ảnh mẫu và/hoặc file .txt,
 * từ đó tự động điều chỉnh Từ Khoá Tăng Chất Lượng & Từ Khoá Phủ Định Mặc Định (UC).
 */
export async function analyzeStyleWithAdvisor(
  input: StyleAdvisorInput,
  onMetadata?: (meta: SharedExecutionMetadata) => void
): Promise<StyleAdvisorResult> {
  const imageFiles = (input.files || []).filter((f) => f.mimeType.startsWith('image/') && f.base64Data);
  const textFiles = (input.files || []).filter(
    (f) => !f.mimeType.startsWith('image/') && typeof f.textContent === 'string' && f.textContent.trim() !== ''
  );

  let combinedText = '';
  for (const tf of textFiles) {
    const chunk = tf.textContent!.trim().slice(0, MAX_TXT_CHARS_PER_FILE);
    const entry = `--- Tệp: ${tf.name} ---\n${chunk}\n`;
    if (combinedText.length + entry.length > MAX_TOTAL_TXT_CHARS) {
      break;
    }
    combinedText += entry;
  }

  if (imageFiles.length === 0 && !combinedText.trim() && !input.userInstruction.trim()) {
    throw new Error('Vui lòng tải lên ít nhất 1 file ảnh / file .txt hoặc nhập yêu cầu phong cách.');
  }

  const promptText = buildLatentStyleAdvisorPrompt({
    userInstruction: input.userInstruction,
    currentQualityTags: input.currentQualityTags,
    currentNegativePrompt: input.currentNegativePrompt,
    referenceText: combinedText,
    hasImage: imageFiles.length > 0,
  });

  const parts: any[] = [{ text: promptText }];
  for (const img of imageFiles) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType || 'image/jpeg',
        data: img.base64Data,
      },
    });
  }

  let capturedMeta: SharedExecutionMetadata | undefined;

  const result = await executeSharedUnary({
    category: 'main',
    overrideModel: input.selectedModel || undefined,
    purpose: 'Cố vấn hỗ trợ phân tích phong cách ảnh/txt & cập nhật Quality/UC',
    callerFile: 'services/latentStyleAdvisorService.ts',
    contents: [
      {
        role: 'user',
        parts,
      },
    ],
    configOptions: {
      responseMimeType: 'application/json',
    },
    useGoogleSearch: false,
    enableSearchFallbackToText: true,
    priority: 1,
    signal: input.signal,
    forceZeroBudgetDefault: true,
    overrideThinkingLevel: input.thinkingLevel,
    overrideSettings: input.apiSettingsOverride,
    payloadPreview: JSON.stringify({
      imagesCount: imageFiles.length,
      textFilesCount: textFiles.length,
      instructionPreview: input.userInstruction.slice(0, 120),
    }),
    onMetadata: (meta) => {
      capturedMeta = meta;
      onMetadata?.(meta);
    },
  });

  const parsed = parseAdvisorJsonResponse(result.fullText);

  return {
    qualityTags: parsed.qualityTags || input.currentQualityTags,
    negativePrompt: parsed.negativePrompt || input.currentNegativePrompt,
    styleSummary: parsed.styleSummary,
    metadata: capturedMeta,
  };
}
