import { supportsMinimalThinkingForModel } from "../../utils/modelConfigSanitizer";

export type OpenAiReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh";

export interface ParsedOpenAiSseDelta {
  textDelta: string;
  thoughtDelta: string;
  finishReason: string | null;
  chunkError: { code?: number; message: string; status?: string } | null;
}

export interface MapThinkingToOpenAiOptions {
  omitReasoningEffort?: boolean;
}

function normalizeModelId(modelName?: string): string {
  return (modelName || "").replace(/^models\//i, "").trim().toLowerCase();
}

function supportsXHighEffort(cleanId: string): boolean {
  return (
    cleanId.includes("gemini-4") &&
    (cleanId.includes("hydrogen") || cleanId.includes("neon"))
  );
}

function isGemini25Model(cleanId: string): boolean {
  return cleanId.includes("gemini-2.5");
}

function isNonThinkingModel(cleanId: string): boolean {
  if (!cleanId) return true;
  const blockedKeywords = [
    "gemma",
    "embedding",
    "embed",
    "imagen",
    "-image",
    "-tts",
    "-transcribe",
    "-live",
    "veo",
    "lyria",
    "genie",
    "decision",
    "robotics",
    "computer-use",
  ];
  return blockedKeywords.some((kw) => cleanId.includes(kw));
}

/**
 * Ánh xạ cấu hình thinkingConfig (thinkingLevel / thinkingBudget) sang tham số
 * `reasoning_effort` tương thích với chuẩn OpenAI /v1 và Google OpenAI Compatibility.
 */
export function mapThinkingConfigToOpenAiFields(
  modelName: string,
  config?: Record<string, any>,
  options?: MapThinkingToOpenAiOptions
): Record<string, any> {
  if (options?.omitReasoningEffort) {
    return {};
  }

  const cleanId = normalizeModelId(modelName);
  if (!cleanId || isNonThinkingModel(cleanId)) {
    return {};
  }

  const thinkingConfig = config?.thinkingConfig;
  if (!thinkingConfig || typeof thinkingConfig !== "object") {
    return {};
  }

  let effort: OpenAiReasoningEffort | undefined;
  const rawLevel = thinkingConfig.thinkingLevel;
  const rawBudget = thinkingConfig.thinkingBudget;

  if (rawLevel !== undefined && rawLevel !== null && String(rawLevel).trim() !== "") {
    const upper = String(rawLevel).trim().toUpperCase();
    switch (upper) {
      case "MINIMAL":
        if (isGemini25Model(cleanId)) {
          effort = "none";
        } else if (supportsMinimalThinkingForModel(cleanId)) {
          effort = "minimal";
        } else {
          effort = "low";
        }
        break;
      case "LOW":
        effort = "low";
        break;
      case "MEDIUM":
        effort = "medium";
        break;
      case "HIGH":
        effort = "high";
        break;
      case "XHIGH":
        effort = supportsXHighEffort(cleanId) ? "xhigh" : "high";
        break;
      default:
        break;
    }
  } else if (typeof rawBudget === "number" && !Number.isNaN(rawBudget)) {
    if (rawBudget <= 0) {
      if (isGemini25Model(cleanId)) {
        effort = "none";
      } else if (supportsMinimalThinkingForModel(cleanId)) {
        effort = "minimal";
      } else {
        effort = "low";
      }
    } else if (rawBudget < 4000) {
      effort = "low";
    } else if (rawBudget < 12000) {
      effort = "medium";
    } else {
      effort = "high";
    }
  }

  if (!effort) {
    return {};
  }

  return { reasoning_effort: effort };
}

/**
 * Chuẩn hóa nội dung text từ field `content` dạng string hoặc array parts OpenAI.
 */
function extractOpenAiContentString(rawContent: any): string {
  if (typeof rawContent === "string") {
    return rawContent;
  }
  if (Array.isArray(rawContent)) {
    return rawContent
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item.text === "string") return item.text;
        return "";
      })
      .join("");
  }
  return "";
}

/**
 * Chuẩn hóa finishReason từ Gemini Native sang format chung nếu proxy trả cấu trúc `candidates`.
 */
function normalizeGeminiFinishReason(rawReason: any): string | null {
  if (typeof rawReason !== "string" || rawReason.trim() === "") return null;
  const upper = rawReason.trim().toUpperCase();
  if (
    upper === "SAFETY" ||
    upper === "PROHIBITED_CONTENT" ||
    upper === "BLOCKLIST" ||
    upper === "SPII" ||
    upper === "RECITATION"
  ) {
    return "content_filter";
  }
  return rawReason.trim();
}

/**
 * Phân tích một chunk SSE từ endpoint OpenAI-compatible (/v1):
 * Bóc tách đầy đủ content, reasoning_content/reasoning, finish_reason, error payload
 * và hỗ trợ fallback khi proxy trả payload theo cấu trúc Gemini Native (`candidates`).
 */
export function parseOpenAiSseChunk(parsed: any): ParsedOpenAiSseDelta {
  if (!parsed || typeof parsed !== "object") {
    return {
      textDelta: "",
      thoughtDelta: "",
      finishReason: null,
      chunkError: null,
    };
  }

  if (parsed.error) {
    const errObj = parsed.error;
    const message =
      typeof errObj === "string"
        ? errObj
        : errObj?.message || JSON.stringify(errObj);
    return {
      textDelta: "",
      thoughtDelta: "",
      finishReason: null,
      chunkError: {
        code: typeof errObj?.code === "number" ? errObj.code : undefined,
        message: String(message || "Lỗi luồng OpenAI /v1."),
        status: typeof errObj?.status === "string" ? errObj.status : undefined,
      },
    };
  }

  // Fallback: Một số proxy dưới đường dẫn /v1 vẫn trả chunk định dạng Gemini (`candidates[0].content.parts`)
  if (Array.isArray(parsed.candidates) && parsed.candidates.length > 0 && !Array.isArray(parsed.choices)) {
    const candidate = parsed.candidates[0];
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    let textDelta = "";
    let thoughtDelta = "";
    for (const part of parts) {
      if (!part || typeof part.text !== "string") continue;
      if (part.thought) {
        thoughtDelta += part.text;
      } else {
        textDelta += part.text;
      }
    }
    const finishReason = normalizeGeminiFinishReason(candidate?.finishReason);
    return {
      textDelta,
      thoughtDelta,
      finishReason,
      chunkError: null,
    };
  }

  const choice = parsed?.choices?.[0];
  const delta = choice?.delta || choice?.message || {};

  const textDelta = extractOpenAiContentString(
    delta.content !== undefined ? delta.content : choice?.text
  );

  let thoughtDelta = "";
  if (typeof delta.reasoning_content === "string") {
    thoughtDelta = delta.reasoning_content;
  } else if (typeof delta.reasoning === "string") {
    thoughtDelta = delta.reasoning;
  } else if (typeof delta.thought === "string") {
    thoughtDelta = delta.thought;
  }

  const rawFinish = choice?.finish_reason ?? parsed?.finish_reason ?? null;
  const finishReason =
    typeof rawFinish === "string" && rawFinish.trim() !== ""
      ? rawFinish.trim()
      : null;

  return {
    textDelta,
    thoughtDelta,
    finishReason,
    chunkError: null,
  };
}

/**
 * Kiểm tra xem lỗi /v1 có phải là trường hợp nên thử fallback sang /v1beta (chế độ auto)
 * hoặc thử lại không kèm reasoning_effort (với proxy ngoài) hay không.
 */
export function isV1FallbackEligibleError(err: any): boolean {
  if (!err) return false;
  if (err.isEmptyV1Stream) return true;
  const status = Number(err.status || err.statusCode || 0);
  const msg = String(err.message || err || "").toLowerCase();
  if (
    msg.includes("aborterror") ||
    msg.includes("401") ||
    msg.includes("403") ||
    msg.includes("429") ||
    msg.includes("quota") ||
    msg.includes("resource_exhausted") ||
    msg.includes("api_key_invalid")
  ) {
    return false;
  }
  if (
    msg.includes("luồng phản hồi /v1 kết thúc rỗng") ||
    msg.includes("chỉ sinh nội dung suy nghĩ") ||
    msg.includes("upstream /v1 trả về luồng 0 byte") ||
    msg.includes("upstream stream interrupted") ||
    msg.includes("timed out")
  ) {
    return true;
  }
  if (
    status === 400 &&
    (msg.includes("reasoning_effort") ||
      msg.includes("unknown field") ||
      msg.includes("invalid_argument") ||
      msg.includes("cannot find field"))
  ) {
    return true;
  }
  return status === 502 || status === 504;
}
