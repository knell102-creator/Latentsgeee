import type { GoogleGenAI } from "@google/genai";
import type { ApiConfig, ApiProtocolMode } from "../../types";
import {
  resolveProxyEndpoint,
  callProxyOpenAiUnary,
  streamProxyOpenAiChunks,
} from "./proxyTransportFallback";
import { isV1FallbackEligibleError } from "./openAiThinkingAdapter";
import { sanitizeTargetModelConfig } from "../../utils/modelConfigSanitizer";

export type ResolvedApiProtocol = "v1" | "v1beta";

/**
 * 5 model ưu tiên định tuyến sang /v1 (OpenAI) khi ở chế độ Tự động.
 */
export const V1_AUTO_TARGET_MODELS = new Set<string>([
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
]);

export function normalizeProtocolModelId(modelName?: string): string {
  if (!modelName) return "";
  return modelName.replace(/^models\//i, "").trim().toLowerCase();
}

/**
 * Xác định giao thức hiệu lực (/v1 hoặc /v1beta) cho một model dựa trên chế độ đang chọn.
 */
export function resolveModelApiProtocol(
  modelName: string,
  mode?: ApiProtocolMode
): ResolvedApiProtocol {
  if (mode === "v1") return "v1";
  if (mode === "v1beta") return "v1beta";

  const cleanId = normalizeProtocolModelId(modelName);
  if (V1_AUTO_TARGET_MODELS.has(cleanId)) {
    return "v1";
  }
  return "v1beta";
}

export interface OpenAiV1TransportResolution {
  useV1: boolean;
  protocol: ResolvedApiProtocol;
  proxyRawUrl?: string;
  proxyKey?: string;
  endpointType: "proxy" | "internal_proxy" | "google_openai_compat" | "google_v1beta";
}

/**
 * Kiểm tra xem cuộc gọi hiện tại cho `modelName` có nên đi qua đường truyền /v1 (OpenAI) hay không,
 * đồng thời trả về endpoint và API Key phù hợp theo nguồn API (`proxy`, `user`, `system`).
 */
export function shouldUseOpenAiV1Transport(
  modelName: string,
  settings: ApiConfig,
  category?: string,
  apiKeyOverride?: string
): OpenAiV1TransportResolution {
  const protocol = resolveModelApiProtocol(modelName, settings.apiProtocolMode);
  if (protocol === "v1beta") {
    return {
      useV1: false,
      protocol: "v1beta",
      endpointType: "google_v1beta",
    };
  }

  // Nguồn Proxy ngoài (Proxy 1 hoặc Proxy 2 cho combat/economy)
  if (settings.apiKeySource === "proxy") {
    const proxyInfo = resolveProxyEndpoint(settings, category);
    if (proxyInfo && proxyInfo.rawUrl) {
      return {
        useV1: true,
        protocol: "v1",
        proxyRawUrl: proxyInfo.rawUrl,
        proxyKey: proxyInfo.proxyKey,
        endpointType: "proxy",
      };
    }
  }

  // Nguồn Key Cá Nhân hoặc Key Hệ Thống -> đi qua OpenAI compatibility endpoint của Google
  const effectiveKey =
    settings.apiKeySource === "system"
      ? (typeof process !== "undefined" && (process.env?.GEMINI_API_KEY || process.env?.API_KEY)) ||
        "system-proxy-key"
      : (apiKeyOverride || "").trim() ||
        (settings.userApiKeys || []).map((k) => k.trim()).find(Boolean) ||
        "system-proxy-key";

  if (typeof window !== "undefined") {
    const isNetlifyEnv =
      window.location.hostname.includes("netlify.app") ||
      window.location.hostname.includes("netlify");
    const proxyPrefix = isNetlifyEnv
      ? "/.netlify/functions/gemini-proxy"
      : "/api/gemini/proxy";
    return {
      useV1: true,
      protocol: "v1",
      proxyRawUrl: `${window.location.origin}${proxyPrefix}/v1beta/openai/chat/completions`,
      proxyKey: effectiveKey,
      endpointType: "internal_proxy",
    };
  }

  return {
    useV1: true,
    protocol: "v1",
    proxyRawUrl: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    proxyKey: effectiveKey,
    endpointType: "google_openai_compat",
  };
}

export async function executeProtocolAwareUnary(params: {
  ai: GoogleGenAI;
  modelName: string;
  contents: any;
  config?: any;
  settings: ApiConfig;
  category?: string;
  apiKeyOverride?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  purpose?: string;
  callerFile?: string;
}): Promise<any> {
  const {
    ai,
    modelName,
    contents,
    config,
    settings,
    category,
    apiKeyOverride,
    signal,
    timeoutMs,
    purpose = "Tạo nội dung AI",
    callerFile = "apiProtocolRouter.ts",
  } = params;

  const resolution = shouldUseOpenAiV1Transport(modelName, settings, category, apiKeyOverride);
  const canFallbackToV1Beta =
    (!settings.apiProtocolMode || settings.apiProtocolMode === "auto") &&
    resolution.endpointType !== "proxy";
  const startTime = Date.now();

  if (resolution.useV1 && resolution.proxyRawUrl) {
    try {
      const res = await callProxyOpenAiUnary({
        proxyRawUrl: resolution.proxyRawUrl,
        proxyKey: resolution.proxyKey,
        modelName,
        contents: Array.isArray(contents) ? contents : [{ role: "user", parts: [{ text: String(contents || "") }] }],
        config,
        signal,
        timeoutMs: timeoutMs || (settings.apiTimeout || 60) * 1000,
        allowRetryWithoutReasoning: resolution.endpointType === "proxy",
      });
      const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(
        `[Protocol: /v1 OpenAI] Nguồn: ${settings.apiKeySource} : ${modelName} : ${elapsedSec}s : ${purpose} : ${callerFile}`
      );
      return res;
    } catch (v1Err: any) {
      if (!canFallbackToV1Beta || signal?.aborted || !isV1FallbackEligibleError(v1Err)) {
        throw v1Err;
      }
      console.warn(
        `[Protocol Fallback /v1 -> /v1beta] ${modelName} chuyển sang /v1beta Google Native sau lỗi /v1: ${v1Err?.message || v1Err}`
      );
    }
  }

  const nativeConfig = sanitizeTargetModelConfig(modelName, config, { category });
  const res = await ai.models.generateContent({
    model: modelName,
    contents,
    config: nativeConfig,
  });
  const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(
    `[Protocol: /v1beta Google] Nguồn: ${settings.apiKeySource} : ${modelName} : ${elapsedSec}s : ${purpose} : ${callerFile}`
  );
  return res;
}

export async function executeProtocolAwareStream(params: {
  ai: GoogleGenAI;
  modelName: string;
  contents: any;
  config?: any;
  settings: ApiConfig;
  category?: string;
  apiKeyOverride?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  purpose?: string;
  callerFile?: string;
}): Promise<AsyncIterable<any>> {
  const {
    ai,
    modelName,
    contents,
    config,
    settings,
    category,
    apiKeyOverride,
    signal,
    timeoutMs,
    purpose = "Tạo luồng nội dung AI",
    callerFile = "apiProtocolRouter.ts",
  } = params;

  const resolution = shouldUseOpenAiV1Transport(modelName, settings, category, apiKeyOverride);
  const canFallbackToV1Beta =
    (!settings.apiProtocolMode || settings.apiProtocolMode === "auto") &&
    resolution.endpointType !== "proxy";
  const startTime = Date.now();

  const openV1BetaStream = async (): Promise<AsyncIterable<any>> => {
    const nativeConfig = sanitizeTargetModelConfig(modelName, config, { category });
    try {
      return await ai.models.generateContentStream({
        model: modelName,
        contents,
        config: nativeConfig,
      });
    } catch (streamErr: any) {
      const errStr =
        typeof streamErr === "string"
          ? streamErr
          : streamErr?.message || JSON.stringify(streamErr);
      if (
        errStr.includes("PROXY_GENERATION_DISABLED") ||
        errStr.includes("streamGenerateContent is not supported")
      ) {
        const singleRes = await ai.models.generateContent({
          model: modelName,
          contents,
          config: nativeConfig,
        });
        return (async function* () {
          yield singleRes;
        })();
      }
      throw streamErr;
    }
  };

  if (resolution.useV1 && resolution.proxyRawUrl) {
    const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(
      `[Protocol: /v1 OpenAI Stream] Nguồn: ${settings.apiKeySource} : ${modelName} : ${elapsedSec}s : ${purpose} : ${callerFile}`
    );
    const v1Iterable = streamProxyOpenAiChunks({
      proxyRawUrl: resolution.proxyRawUrl,
      proxyKey: resolution.proxyKey,
      modelName,
      contents: Array.isArray(contents) ? contents : [{ role: "user", parts: [{ text: String(contents || "") }] }],
      config,
      signal,
      timeoutMs: timeoutMs || (settings.apiTimeout || 60) * 1000,
      allowRetryWithoutReasoning: resolution.endpointType === "proxy",
    });

    return (async function* () {
      let yieldedAnyText = false;
      try {
        for await (const chunk of v1Iterable) {
          if (chunk?.text) {
            yieldedAnyText = true;
          }
          yield chunk;
        }
      } catch (v1StreamErr: any) {
        if (
          !yieldedAnyText &&
          canFallbackToV1Beta &&
          !signal?.aborted &&
          isV1FallbackEligibleError(v1StreamErr)
        ) {
          console.warn(
            `[Protocol Fallback Stream /v1 -> /v1beta] ${modelName} tự động chuyển sang /v1beta Google Native sau lỗi /v1: ${v1StreamErr?.message || v1StreamErr}`
          );
          const nativeStream = await openV1BetaStream();
          for await (const nativeChunk of nativeStream) {
            yield nativeChunk;
          }
          return;
        }
        throw v1StreamErr;
      }
    })();
  }

  const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(
    `[Protocol: /v1beta Google Stream] Nguồn: ${settings.apiKeySource} : ${modelName} : ${elapsedSec}s : ${purpose} : ${callerFile}`
  );

  return await openV1BetaStream();
}

export interface RawProxyModelItem {
  id: string;
  name: string;
  supportedGenerationMethods?: string[];
}

/**
 * Tải danh sách model từ Proxy dựa theo chế độ giao thức đang chọn (v1 / v1beta / auto).
 */
export async function fetchProxyModelsListByProtocol(
  rawProxyUrl: string,
  proxyKey?: string,
  protocolMode?: ApiProtocolMode
): Promise<RawProxyModelItem[]> {
  let root = (rawProxyUrl || "").trim();
  while (root.endsWith("/")) root = root.slice(0, -1);
  const lower = root.toLowerCase();
  if (lower.endsWith("/v1beta")) root = root.slice(0, -7);
  else if (lower.endsWith("/v1")) root = root.slice(0, -3);
  while (root.endsWith("/")) root = root.slice(0, -1);

  if (!root) return [];

  const candidateUrls: string[] = [];
  if (protocolMode === "v1") {
    candidateUrls.push(`${root}/v1/models`, `${root}/models`);
  } else if (protocolMode === "v1beta") {
    candidateUrls.push(`${root}/v1beta/models`, `${root}/models`);
  } else {
    // Tự động: thử kết hợp cả /v1/models và /v1beta/models để không bỏ sót model nào
    candidateUrls.push(`${root}/v1/models`, `${root}/v1beta/models`, `${root}/models`);
  }

  const headers: Record<string, string> = {
    Authorization: proxyKey ? `Bearer ${proxyKey}` : "",
    "x-goog-api-key": proxyKey || "",
  };

  const merged = new Map<string, RawProxyModelItem>();
  let lastErr: any = null;

  const parseModelsPayload = (data: any): RawProxyModelItem[] => {
    const items: RawProxyModelItem[] = [];
    if (Array.isArray(data?.data)) {
      for (const m of data.data) {
        if (m?.id) {
          items.push({
            id: m.id,
            name: m.id,
            supportedGenerationMethods: m.supported_generation_methods || m.supportedGenerationMethods,
          });
        }
      }
    } else if (Array.isArray(data?.models)) {
      for (const m of data.models) {
        const id = m.name ? String(m.name).replace(/^models\//, "") : m.id;
        if (id) {
          items.push({
            id,
            name: m.displayName || id,
            supportedGenerationMethods: m.supportedGenerationMethods || m.supported_generation_methods,
          });
        }
      }
    }
    return items;
  };

  for (const url of Array.from(new Set(candidateUrls))) {
    try {
      const response = await fetch(url, { headers });
      if (!response.ok) {
        lastErr = new Error(`HTTP ${response.status} khi tải model từ ${url}`);
        continue;
      }
      const data = await response.json();
      const parsed = parseModelsPayload(data);
      for (const item of parsed) {
        if (!merged.has(item.id)) {
          merged.set(item.id, item);
        }
      }
      // Ở chế độ đơn (v1 hoặc v1beta), tìm thấy kết quả hợp lệ là dừng ngay
      if (protocolMode !== "auto" && merged.size > 0) {
        break;
      }
    } catch (err) {
      lastErr = err;
    }
  }

  if (merged.size === 0 && lastErr) {
    throw lastErr;
  }

  return Array.from(merged.values());
}

