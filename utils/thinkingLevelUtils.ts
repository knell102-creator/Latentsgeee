import { ThinkingLevel } from "@google/genai";
import { ApiConfig, FallbackSettings } from "../types";

export type ThinkingLevelValue = 'auto' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh';
export type SupportedThinkingLevel = Exclude<ThinkingLevelValue, 'auto'>;

export const THINKING_LEVEL_LABELS: Record<SupportedThinkingLevel, string> = {
  minimal: "MINIMAL (Tối thiểu - Phản hồi nhanh)",
  low: "LOW (Thấp - Tiết kiệm & Nhanh)",
  medium: "MEDIUM (Trung bình - Cân bằng)",
  high: "HIGH (Cao - Suy luận sâu)",
  xhigh: "XHIGH (Cực cao - Phân tích toàn diện)",
};

export const THINKING_LEVEL_SHORT_LABELS: Record<ThinkingLevelValue, string> = {
  auto: "Auto",
  minimal: "MINIMAL",
  low: "LOW",
  medium: "MEDIUM",
  high: "HIGH",
  xhigh: "XHIGH",
};

const THINKING_BUDGET_MAP_25: Record<SupportedThinkingLevel, number> = {
  minimal: 0,
  low: 2048,
  medium: 8192,
  high: 24576,
  xhigh: 32768,
};

export const cleanThinkingModelId = (modelId: string): string => {
  if (!modelId) return '';
  return modelId.replace(/^models\//, '').trim();
};

export const ZERO_BUDGET_DEFAULT_MODELS = new Set<string>([
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
]);

/**
 * Kiểm tra model có nằm trong 5 model mặc định chạy với Thinking Budget = 0 hay không
 * (gemini-4-hydrogen, gemini-3.8-flash, gemini-3.7-flash, gemini-3.6-flash, gemini-3.5-flash).
 */
export function isZeroBudgetDefaultModel(modelId: string): boolean {
  const cleanId = cleanThinkingModelId(modelId).toLowerCase();
  if (!cleanId || cleanId.includes('lite')) return false;
  return (
    ZERO_BUDGET_DEFAULT_MODELS.has(cleanId) ||
    cleanId.startsWith('gemini-4-hydrogen-') ||
    cleanId.startsWith('gemini-3.8-flash-') ||
    cleanId.startsWith('gemini-3.7-flash-') ||
    cleanId.startsWith('gemini-3.6-flash-') ||
    cleanId.startsWith('gemini-3.5-flash-')
  );
}

export const DEFAULT_LOW_THINKING_LEVEL_MAP: Record<string, SupportedThinkingLevel> = {};

/**
 * Giữ lại để tương thích ngược; 5 model mục tiêu nay chạy mặc định Thinking Budget = 0 thay vì ép LOW.
 */
export function isDefaultLowThinkingModel(_modelId: string): boolean {
  return false;
}

export function getDefaultThinkingLevelForModel(_modelId: string): ThinkingLevelValue {
  return 'auto';
}

export function getEffectiveThinkingLevel(
  modelId: string,
  modelThinkingLevels?: Record<string, string>
): ThinkingLevelValue {
  const cleanId = cleanThinkingModelId(modelId);
  const rawSelected =
    modelThinkingLevels?.[cleanId] ??
    modelThinkingLevels?.[modelId] ??
    modelThinkingLevels?.[cleanId.toLowerCase()];
  if (rawSelected) {
    return rawSelected.toLowerCase() as ThinkingLevelValue;
  }
  return getDefaultThinkingLevelForModel(cleanId);
}

export function mergeDefaultThinkingLevels(
  modelThinkingLevels?: Record<string, string>
): Record<string, string> {
  return {
    ...(modelThinkingLevels || {}),
  };
}

export function updateModelThinkingLevelMap(
  prev: Record<string, string>,
  modelId: string,
  level: string
): Record<string, string> {
  const cleanId = cleanThinkingModelId(modelId);
  const next = { ...prev };
  if (!level || level === 'auto') {
    delete next[cleanId];
  } else {
    next[cleanId] = level;
  }
  return next;
}

/**
 * Kiểm tra khả năng hỗ trợ Thinking Level của từng model Gemini.
 * Trả về mảng các mức suy luận hợp lệ, hoặc mảng rỗng [] nếu model không hỗ trợ thinking.
 */
export function getSupportedThinkingLevels(modelId: string): SupportedThinkingLevel[] {
  const cleanId = cleanThinkingModelId(modelId).toLowerCase();
  if (!cleanId) return [];

  // Loại bỏ các dòng model không hỗ trợ thinking hoặc không phải text generation
  const unsupportedKeywords = [
    'gemma',
    'embedding',
    'embed',
    'imagen',
    'image',
    'tts',
    'transcribe',
    'live',
    'audio',
    'computer-use',
    'robotics',
    'veo',
    'lyria',
    'genie',
    'decision',
    '1.5',
    '2.0',
    'lite',
  ];
  if (unsupportedKeywords.some((kw) => cleanId.includes(kw))) {
    return [];
  }

  if (!cleanId.includes('gemini')) {
    return [];
  }

  // Gemini 4 Series
  if (cleanId.includes('gemini-4')) {
    if (cleanId.includes('neon') || cleanId.includes('hydrogen')) {
      return ['low', 'medium', 'high', 'xhigh'];
    }
    // gemini-4-argon, gemini-4-carbon và các biến thể Gemini 4 khác
    return ['low', 'medium', 'high'];
  }

  // Gemini 3 Series
  if (cleanId.includes('gemini-3')) {
    if (cleanId.includes('pro')) {
      return ['low', 'medium', 'high'];
    }
    return ['minimal', 'low', 'medium', 'high'];
  }

  // Gemini 2.5 Series
  if (cleanId.includes('gemini-2.5')) {
    return ['low', 'medium', 'high'];
  }

  // Alias *-latest
  if (cleanId.includes('gemini-flash-latest') || cleanId.includes('gemini-flash-lite-latest')) {
    return ['minimal', 'low', 'medium', 'high'];
  }
  if (cleanId.includes('gemini-pro-latest')) {
    return ['low', 'medium', 'high'];
  }

  return [];
}

/**
 * Danh sách mức Thinking Level hiển thị cho các model tạo prompt tạo ảnh.
 * Luôn trả về danh sách mức hợp lệ cho mọi model (kể cả model lite hoặc model proxy tùy chỉnh)
 * để giao diện luôn hiển thị tùy chọn Thinking Level.
 */
export function getImagePromptThinkingLevels(modelId: string): SupportedThinkingLevel[] {
  const standard = getSupportedThinkingLevels(modelId);
  if (standard.length > 0) {
    return standard;
  }

  const cleanId = cleanThinkingModelId(modelId).toLowerCase();
  if (cleanId.includes('gemini-4')) {
    return ['low', 'medium', 'high', 'xhigh'];
  }
  if (cleanId.includes('gemini-2.5')) {
    return ['low', 'medium', 'high'];
  }
  return ['minimal', 'low', 'medium', 'high', 'xhigh'];
}

export interface ConfigurableThinkingModelItem {
  id: string;
  name: string;
  supportedLevels: SupportedThinkingLevel[];
  roles: string[];
}

export function getThinkingConfigurableModels(params: {
  selectedModel: string;
  selectedEconomyModel: string;
  selectedCombatModel: string;
  storyFallback?: FallbackSettings;
  economyFallback?: FallbackSettings;
  combatFallback?: FallbackSettings;
  availableModels: { id: string; name: string }[];
  secondaryModels?: { id: string; name: string }[];
}): ConfigurableThinkingModelItem[] {
  const {
    selectedModel,
    selectedEconomyModel,
    selectedCombatModel,
    storyFallback,
    economyFallback,
    combatFallback,
    availableModels,
    secondaryModels = [],
  } = params;

  const allKnownModels = [...availableModels, ...secondaryModels];
  const resolveName = (id: string): string => {
    const clean = cleanThinkingModelId(id);
    const found = allKnownModels.find(
      (m) => cleanThinkingModelId(m.id) === clean
    );
    return found?.name || clean;
  };

  const map = new Map<string, ConfigurableThinkingModelItem>();

  const registerModel = (rawId: string | undefined, role: string) => {
    if (!rawId) return;
    const cleanId = cleanThinkingModelId(rawId);
    if (!cleanId) return;

    const supportedLevels = getSupportedThinkingLevels(cleanId);
    if (supportedLevels.length === 0) return;

    const existing = map.get(cleanId);
    if (existing) {
      if (!existing.roles.includes(role)) {
        existing.roles.push(role);
      }
    } else {
      map.set(cleanId, {
        id: cleanId,
        name: resolveName(cleanId),
        supportedLevels,
        roles: [role],
      });
    }
  };

  registerModel(selectedModel, 'Cốt truyện');
  registerModel(selectedEconomyModel, 'Kinh tế');
  registerModel(selectedCombatModel, 'Chiến đấu');

  (storyFallback?.customList || []).forEach((id) => registerModel(id, 'Dự phòng'));
  (economyFallback?.customList || []).forEach((id) => registerModel(id, 'Dự phòng'));
  (combatFallback?.customList || []).forEach((id) => registerModel(id, 'Dự phòng'));

  return Array.from(map.values());
}

/**
 * Áp dụng cấu hình thinkingConfig (thinkingLevel / thinkingBudget) vào payload gọi API Gemini.
 * - 5 model (gemini-4-hydrogen, gemini-3.8/3.7/3.6/3.5-flash) hoặc khi chạy nguồn Proxy: mặc định luôn chạy với thinkingBudget: 0.
 * - Các model khác (nguồn System / User Key): chạy theo thiết lập trong "Thiết Lập API Gemini" (modelThinkingLevels, thinkingBudget, useDeepReasoning, slowThinking).
 */
export function applyThinkingConfig(
  modelId: string,
  config: Record<string, any> = {},
  settings?: ApiConfig
): Record<string, any> {
  const cleanId = cleanThinkingModelId(modelId);
  const lowerId = cleanId.toLowerCase();
  const nextConfig = { ...config };

  // Gemini 4 không hỗ trợ temperature, topP, topK, candidateCount
  if (lowerId.includes('gemini-4')) {
    delete nextConfig.temperature;
    delete nextConfig.topP;
    delete nextConfig.topK;
    delete nextConfig.candidateCount;
  }

  const supported = getSupportedThinkingLevels(cleanId);
  const selectedLevel = getEffectiveThinkingLevel(cleanId, settings?.modelThinkingLevels);
  const isProxySource = settings?.apiKeySource === 'proxy';
  const isNonTextOrSpecialModel =
    !cleanId ||
    ['imagen', 'image', 'tts', 'transcribe', 'live', 'embedding', 'embed', 'veo', 'lyria', 'genie', 'decision', 'robotics', 'computer-use'].some(
      (kw) => lowerId.includes(kw)
    );

  // 1. Nhóm 5 model mục tiêu hoặc nguồn Proxy: mặc định luôn chạy với thinkingBudget = 0
  if (isZeroBudgetDefaultModel(cleanId) || (isProxySource && !isNonTextOrSpecialModel)) {
    if (
      selectedLevel &&
      selectedLevel !== 'auto' &&
      supported.includes(selectedLevel as SupportedThinkingLevel)
    ) {
      const typedLevel = selectedLevel as SupportedThinkingLevel;
      if (lowerId.includes('gemini-2.5')) {
        nextConfig.thinkingConfig = {
          thinkingBudget: THINKING_BUDGET_MAP_25[typedLevel],
        };
      } else {
        nextConfig.thinkingConfig = {
          thinkingLevel: typedLevel.toUpperCase() as ThinkingLevel,
        };
      }
      return nextConfig;
    }

    nextConfig.thinkingConfig = {
      thinkingBudget: 0,
    };
    return nextConfig;
  }

  if (supported.length === 0) {
    return nextConfig;
  }

  // 2. Các model khác: ưu tiên mức ThinkingLevel đã cấu hình riêng cho model trong Thiết Lập API Gemini
  if (
    selectedLevel &&
    selectedLevel !== 'auto' &&
    supported.includes(selectedLevel as SupportedThinkingLevel)
  ) {
    const typedLevel = selectedLevel as SupportedThinkingLevel;

    if (lowerId.includes('gemini-2.5')) {
      nextConfig.thinkingConfig = {
        thinkingBudget: THINKING_BUDGET_MAP_25[typedLevel],
      };
    } else {
      nextConfig.thinkingConfig = {
        thinkingLevel: typedLevel.toUpperCase() as ThinkingLevel,
      };
    }
    return nextConfig;
  }

  // 3. Chế độ Mặc định ('auto') cho các model khác: bám sát thiết lập Thinking Budget / Deep Reasoning / Slow Thinking trong "Thiết Lập API Gemini"
  const isFlashLite = lowerId.includes('flash-lite');
  if (!isFlashLite && lowerId.includes('gemini-2.5')) {
    if (settings?.thinkingBudget !== undefined) {
      nextConfig.thinkingConfig = {
        thinkingBudget: Math.min(Math.max(0, settings.thinkingBudget), 24576),
      };
    }
    return nextConfig;
  }

  // Các model Gemini 3 / Gemini 4 / *-latest khác ngoài 5 model trên
  let mappedLevel: SupportedThinkingLevel | undefined;
  if (settings?.useDeepReasoning) {
    mappedLevel = supported.includes('xhigh') ? 'xhigh' : 'high';
  } else if (settings?.slowThinking) {
    mappedLevel = 'high';
  } else if (settings?.thinkingBudget !== undefined) {
    if (settings.thinkingBudget <= 0) {
      mappedLevel = supported.includes('minimal') ? 'minimal' : 'low';
    } else if (settings.thinkingBudget >= 24000) {
      mappedLevel = supported.includes('xhigh') ? 'xhigh' : 'high';
    } else if (settings.thinkingBudget >= 12000) {
      mappedLevel = 'high';
    } else if (settings.thinkingBudget >= 4000) {
      mappedLevel = 'medium';
    } else {
      mappedLevel = 'low';
    }
  }

  if (mappedLevel && supported.includes(mappedLevel)) {
    nextConfig.thinkingConfig = {
      thinkingLevel: mappedLevel.toUpperCase() as ThinkingLevel,
    };
  } else if (lowerId.includes('gemini-4')) {
    delete nextConfig.thinkingConfig;
  }

  return nextConfig;
}

/**
 * Áp dụng Thinking Config riêng cho tác vụ tạo prompt tạo ảnh:
 * - Khi ở mặc định ('auto' hoặc chưa chọn mức): LUÔN LUÔN áp dụng thinkingBudget = 0 cho mọi model
 *   (bất kể model có thuộc danh sách 5 model mặc định hay không, kể cả lite/2.5/3.x/4/proxy).
 * - Khi người dùng chọn rõ một mức Thinking Level: áp dụng mức đã chọn (trên Gemini 2.5 nếu chọn minimal vẫn là 0).
 */
export function applyImagePromptThinkingConfig(
  modelId: string,
  config: Record<string, any> = {},
  settings?: ApiConfig,
  selectedLevelOverride?: string
): Record<string, any> {
  const cleanId = cleanThinkingModelId(modelId);
  const lowerId = cleanId.toLowerCase();
  const nextConfig: Record<string, any> = { ...config };

  if (lowerId.includes('gemini-4')) {
    delete nextConfig.temperature;
    delete nextConfig.topP;
    delete nextConfig.topK;
    delete nextConfig.candidateCount;
  }

  const rawOverride = selectedLevelOverride?.trim().toLowerCase();
  const effectiveLevel =
    rawOverride && rawOverride !== ''
      ? rawOverride
      : getEffectiveThinkingLevel(cleanId, settings?.modelThinkingLevels);

  const supported = getImagePromptThinkingLevels(cleanId);

  if (
    effectiveLevel &&
    effectiveLevel !== 'auto' &&
    supported.includes(effectiveLevel as SupportedThinkingLevel)
  ) {
    const typedLevel = effectiveLevel as SupportedThinkingLevel;
    if (lowerId.includes('gemini-2.5')) {
      nextConfig.thinkingConfig = {
        thinkingBudget: THINKING_BUDGET_MAP_25[typedLevel],
      };
    } else {
      nextConfig.thinkingConfig = {
        thinkingLevel: typedLevel.toUpperCase() as ThinkingLevel,
      };
    }
    return nextConfig;
  }

  // Mặc định luôn áp dụng thinkingBudget = 0 cho tất cả model tạo prompt ảnh
  nextConfig.thinkingConfig = {
    thinkingBudget: 0,
  };
  return nextConfig;
}
