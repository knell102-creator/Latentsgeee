import { ThinkingLevel } from "../types/geminiShared";
export type ThinkingLevelPreference = string;

/**
 * Danh sách chính xác các model Gemini 4 và Gemini 3.x được tối ưu cấu hình & tương thích.
 * Toàn bộ các model khác ngoài 2 danh sách này được giữ nguyên hoàn toàn.
 */
export const TARGET_GEMINI_4_MODELS = [
  "gemini-4-hydrogen",
  "gemini-4-neon",
  "gemini-4-argon",
  "gemini-4-carbon",
] as const;

export const TARGET_GEMINI_3X_FLASH_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
] as const;

const TARGET_GEMINI_4_SET = new Set<string>(TARGET_GEMINI_4_MODELS);
const TARGET_GEMINI_3X_FLASH_SET = new Set<string>(TARGET_GEMINI_3X_FLASH_MODELS);

// Các model Gemini 3.x Flash không hỗ trợ ThinkingLevel.MINIMAL (API trả lỗi 400 INVALID_ARGUMENT)
const GEMINI_3X_NO_MINIMAL_SET = new Set<string>([
  "gemini-3.8-flash",
  "gemini-3.7-flash",
]);

export type SupportedThinkingLevelName = "MINIMAL" | "LOW" | "MEDIUM" | "HIGH" | "XHIGH";

export function normalizeTargetModelId(modelId?: string): string {
  return (modelId || "").replace(/^models\//i, "").trim().toLowerCase();
}

export function isTargetGemini4Model(modelId?: string): boolean {
  return TARGET_GEMINI_4_SET.has(normalizeTargetModelId(modelId));
}

export function isTargetGemini3xFlashModel(modelId?: string): boolean {
  return TARGET_GEMINI_3X_FLASH_SET.has(normalizeTargetModelId(modelId));
}

/**
 * Kiểm tra model có hỗ trợ ThinkingLevel.MINIMAL hay không.
 * Gemini 4, Gemini 3 Pro, và Gemini 3.7/3.8 Flash KHÔNG hỗ trợ MINIMAL.
 */
export function supportsMinimalThinkingForModel(modelId?: string): boolean {
  const cleanId = normalizeTargetModelId(modelId);
  if (!cleanId) return false;
  if (cleanId.startsWith("gemini-4")) return false;
  if (!cleanId.startsWith("gemini-3")) return false;
  if (cleanId.includes("pro")) return false;
  if (GEMINI_3X_NO_MINIMAL_SET.has(cleanId)) return false;
  return cleanId.includes("flash") || cleanId.includes("lite");
}

/**
 * Trả về danh sách các mức ThinkingLevel hợp lệ mà model hỗ trợ để hiển thị cho người dùng chọn.
 * Trả về mảng rỗng nếu model không dùng tham số thinkingLevel (vd: Gemini 2.5, Gemma, Legacy).
 */
export function getSupportedThinkingLevels(modelId?: string): SupportedThinkingLevelName[] {
  const cleanId = normalizeTargetModelId(modelId);
  if (!cleanId) return [];

  if (cleanId.startsWith("gemini-4")) {
    if (cleanId.includes("hydrogen") || cleanId.includes("neon")) {
      return ["LOW", "MEDIUM", "HIGH", "XHIGH"];
    }
    return ["LOW", "MEDIUM", "HIGH"];
  }

  if (cleanId.startsWith("gemini-3")) {
    // Bỏ qua các model chuyên biệt audio/image/tts/live không dùng thinkingLevel văn bản chuẩn
    if (
      cleanId.includes("-tts") ||
      cleanId.includes("-image") ||
      cleanId.includes("-transcribe") ||
      cleanId.includes("-live")
    ) {
      return [];
    }
    if (supportsMinimalThinkingForModel(cleanId)) {
      return ["MINIMAL", "LOW", "MEDIUM", "HIGH"];
    }
    return ["LOW", "MEDIUM", "HIGH"];
  }

  return [];
}

export function toThinkingLevelEnum(
  level?: string | ThinkingLevel | ThinkingLevelPreference
): ThinkingLevel | undefined {
  if (!level) return undefined;
  const upper = String(level).trim().toUpperCase();
  switch (upper) {
    case "MINIMAL":
      return ThinkingLevel.MINIMAL;
    case "LOW":
      return ThinkingLevel.LOW;
    case "MEDIUM":
      return ThinkingLevel.MEDIUM;
    case "HIGH":
      return ThinkingLevel.HIGH;
    case "XHIGH":
      return ThinkingLevel.XHIGH;
    default:
      return undefined;
  }
}

/**
 * Lấy mức ThinkingLevel người dùng đã cấu hình riêng cho model (nếu hợp lệ với model đó).
 */
export function getConfiguredThinkingLevel(
  modelId?: string,
  modelThinkingLevels?: Record<string, ThinkingLevelPreference>
): ThinkingLevel | undefined {
  if (!modelId) return undefined;
  const cleanId = normalizeTargetModelId(modelId);
  const rawChoice = modelThinkingLevels?.[cleanId] ?? modelThinkingLevels?.[modelId];
  if (rawChoice === "auto") return undefined;

  const supported = getSupportedThinkingLevels(cleanId);
  if (!rawChoice) {
    return undefined;
  }

  const upperChoice = String(rawChoice).trim().toUpperCase() as SupportedThinkingLevelName;
  if (!supported.includes(upperChoice)) {
    // Nếu cấu hình cũ chọn MINIMAL nhưng model không hỗ trợ, tự động hạ về LOW an toàn
    if (upperChoice === "MINIMAL" && supported.includes("LOW")) {
      return ThinkingLevel.LOW;
    }
    return undefined;
  }
  return toThinkingLevelEnum(upperChoice);
}

/**
 * Kiểm tra xem model có thuộc 5 model mặc định dùng thinkingBudget = 0 hay không.
 */
export function isZeroBudgetDefaultTargetModel(modelId?: string): boolean {
  const cleanId = normalizeTargetModelId(modelId);
  if (!cleanId || cleanId.includes("lite")) return false;
  return (
    cleanId === "gemini-4-hydrogen" ||
    cleanId.startsWith("gemini-4-hydrogen-") ||
    cleanId === "gemini-3.8-flash" ||
    cleanId.startsWith("gemini-3.8-flash-") ||
    cleanId === "gemini-3.7-flash" ||
    cleanId.startsWith("gemini-3.7-flash-") ||
    cleanId === "gemini-3.6-flash" ||
    cleanId.startsWith("gemini-3.6-flash-") ||
    cleanId === "gemini-3.5-flash" ||
    cleanId.startsWith("gemini-3.5-flash-")
  );
}

/**
 * Ánh xạ ThinkingLevel chuẩn cho nhóm Gemini 4.
 * Hỗ trợ LOW, MEDIUM, HIGH, XHIGH (nếu model cho phép); mặc định dùng LOW để tối ưu tốc độ.
 */
export function mapGemini4ThinkingLevel(
  requested?: string | ThinkingLevel,
  modelId?: string
): ThinkingLevel {
  const normalized = typeof requested === "string" ? requested.trim().toLowerCase() : "";
  const supported = modelId ? getSupportedThinkingLevels(modelId) : ["LOW", "MEDIUM", "HIGH", "XHIGH"];
  if (normalized === "xhigh" && supported.includes("XHIGH")) {
    return ThinkingLevel.XHIGH;
  }
  if (normalized === "high") {
    return ThinkingLevel.HIGH;
  }
  if (normalized === "medium") {
    return ThinkingLevel.MEDIUM;
  }
  return ThinkingLevel.LOW;
}

/**
 * Xác định ThinkingLevel cho các model mục tiêu (Gemini 4 & Gemini 3.x).
 * - Với 5 model (gemini-4-hydrogen, gemini-3.8/3.7/3.6/3.5-flash): nếu không yêu cầu rõ thinkingLevel, trả undefined để dùng thinkingBudget: 0.
 * - Với các model Gemini 4 khác: mặc định dùng LOW hoặc theo requestedMode.
 */
export function resolveTargetModelThinkingLevel(
  modelId: string,
  _category?: string,
  requestedMode?: string
): ThinkingLevel | undefined {
  if (isZeroBudgetDefaultTargetModel(modelId) && !requestedMode) {
    return undefined;
  }

  if (isTargetGemini4Model(modelId)) {
    return mapGemini4ThinkingLevel(requestedMode, modelId);
  }

  if (isTargetGemini3xFlashModel(modelId)) {
    const canMinimal = supportsMinimalThinkingForModel(modelId);
    if (requestedMode === "minimal") {
      return canMinimal ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
    }
    if (requestedMode) {
      const enumVal = toThinkingLevelEnum(requestedMode);
      if (enumVal === ThinkingLevel.MINIMAL && !canMinimal) {
        return ThinkingLevel.LOW;
      }
      return enumVal;
    }
    return ThinkingLevel.LOW;
  }

  return undefined;
}

export interface SanitizeTargetConfigOptions {
  category?: string;
  requestedThinkingMode?: string;
  skipInjectThinkingConfig?: boolean;
}

/**
 * Chuẩn hóa config tương thích cho các model mục tiêu và mức thinkingLevel:
 * - 5 model mặc định thinkingBudget = 0 (gemini-4-hydrogen, gemini-3.8/3.7/3.6/3.5-flash): giữ nguyên thinkingBudget: 0 nếu không có thinkingLevel tường minh.
 * - Gemini 4 (hydrogen, neon, argon, carbon): tự động loại bỏ temperature, topP, topK, candidateCount.
 */
export function sanitizeTargetModelConfig<T extends Record<string, any> | undefined>(
  modelId: string,
  rawConfig: T,
  options?: SanitizeTargetConfigOptions
): T {
  const isG4 = isTargetGemini4Model(modelId);
  const isG3x = isTargetGemini3xFlashModel(modelId);
  const isFiveZeroBudget = isZeroBudgetDefaultTargetModel(modelId);
  const hasInvalidMinimal =
    rawConfig?.thinkingConfig?.thinkingLevel &&
    String(rawConfig.thinkingConfig.thinkingLevel).toUpperCase() === "MINIMAL" &&
    !supportsMinimalThinkingForModel(modelId);

  if (!isG4 && !isG3x && !hasInvalidMinimal) {
    return rawConfig;
  }

  const nextConfig: Record<string, any> = rawConfig ? { ...rawConfig } : {};

  if (isG4) {
    delete nextConfig.temperature;
    delete nextConfig.topP;
    delete nextConfig.topK;
    delete nextConfig.candidateCount;

    if (!options?.skipInjectThinkingConfig) {
      const existingThinkingLevel =
        nextConfig.thinkingConfig?.thinkingLevel || options?.requestedThinkingMode;
      const hasExplicitZeroBudget =
        nextConfig.thinkingConfig?.thinkingBudget === 0 && !existingThinkingLevel;

      if ((isFiveZeroBudget || hasExplicitZeroBudget) && !existingThinkingLevel) {
        nextConfig.thinkingConfig = {
          thinkingBudget:
            nextConfig.thinkingConfig?.thinkingBudget !== undefined
              ? nextConfig.thinkingConfig.thinkingBudget
              : 0,
        };
      } else {
        const mappedLevel = mapGemini4ThinkingLevel(existingThinkingLevel, modelId);
        const prevThinking =
          nextConfig.thinkingConfig && typeof nextConfig.thinkingConfig === "object"
            ? { ...nextConfig.thinkingConfig }
            : {};
        delete prevThinking.thinkingBudget;
        prevThinking.thinkingLevel = mappedLevel;
        nextConfig.thinkingConfig = prevThinking;
      }
    } else if (nextConfig.thinkingConfig) {
      delete nextConfig.thinkingConfig;
    }

    return nextConfig as T;
  }

  if (isG3x && !options?.skipInjectThinkingConfig) {
    const preConfiguredLevel = nextConfig.thinkingConfig?.thinkingLevel;
    const hasExplicitZeroBudget =
      nextConfig.thinkingConfig?.thinkingBudget === 0 &&
      !preConfiguredLevel &&
      !options?.requestedThinkingMode;
    if ((isFiveZeroBudget || hasExplicitZeroBudget) && !preConfiguredLevel && !options?.requestedThinkingMode) {
      nextConfig.thinkingConfig = {
        thinkingBudget:
          nextConfig.thinkingConfig?.thinkingBudget !== undefined
            ? nextConfig.thinkingConfig.thinkingBudget
            : 0,
      };
      return nextConfig as T;
    }

    const targetLevel = preConfiguredLevel
      ? toThinkingLevelEnum(preConfiguredLevel)
      : resolveTargetModelThinkingLevel(
          modelId,
          options?.category,
          options?.requestedThinkingMode
        );

    if (targetLevel) {
      const canMinimal = supportsMinimalThinkingForModel(modelId);
      const safeLevel =
        targetLevel === ThinkingLevel.MINIMAL && !canMinimal ? ThinkingLevel.LOW : targetLevel;
      const prevThinking =
        nextConfig.thinkingConfig && typeof nextConfig.thinkingConfig === "object"
          ? { ...nextConfig.thinkingConfig }
          : {};
      delete prevThinking.thinkingBudget;
      prevThinking.thinkingLevel = safeLevel;
      nextConfig.thinkingConfig = prevThinking;
    } else if (nextConfig.thinkingConfig && typeof nextConfig.thinkingConfig === "object") {
      const prevThinking = { ...nextConfig.thinkingConfig };
      if (prevThinking.thinkingLevel !== undefined) {
        delete prevThinking.thinkingBudget;
      }
      nextConfig.thinkingConfig = prevThinking;
    }
    return nextConfig as T;
  }

  // Bảo vệ cho các model Gemini 3 khác nếu vô tình nhận MINIMAL khi không hỗ trợ
  if (hasInvalidMinimal && nextConfig.thinkingConfig) {
    const prevThinking = { ...nextConfig.thinkingConfig };
    prevThinking.thinkingLevel = ThinkingLevel.LOW;
    delete prevThinking.thinkingBudget;
    nextConfig.thinkingConfig = prevThinking;
  }

  return nextConfig as T;
}
