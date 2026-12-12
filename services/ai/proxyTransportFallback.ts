import { ApiConfig } from "../../types";
import {
  mapThinkingConfigToOpenAiFields,
  parseOpenAiSseChunk,
  isV1FallbackEligibleError,
} from "./openAiThinkingAdapter";

export function extractErrorString(err: any): string {
  if (!err) return "";
  if (typeof err === "string") return err;
  const parts: string[] = [];
  if (err.message) parts.push(String(err.message));
  if (err.statusText) parts.push(String(err.statusText));
  if (err.error?.message) parts.push(String(err.error.message));
  try {
    const serialized = JSON.stringify(err);
    if (serialized && serialized !== "{}") parts.push(serialized);
  } catch (_) {}
  return parts.join(" | ");
}

export function isProxyGenerationDisabledError(err: any): boolean {
  const errStr = extractErrorString(err);
  if (!errStr) return false;
  const lower = errStr.toLowerCase();
  return (
    lower.includes("proxy_generation_disabled") ||
    lower.includes("generatecontent is not supported") ||
    lower.includes("streamgeneratecontent is not supported") ||
    lower.includes("generatecontentstream is not supported")
  );
}

export function isGenerateContentSpecificallyDisabled(err: any): boolean {
  const lower = extractErrorString(err).toLowerCase();
  return (
    lower.includes("generatecontent is not supported") &&
    !lower.includes("streamgeneratecontent is not supported")
  );
}

export function isStreamGenerateContentSpecificallyDisabled(err: any): boolean {
  const lower = extractErrorString(err).toLowerCase();
  return (
    (lower.includes("streamgeneratecontent is not supported") ||
      lower.includes("generatecontentstream is not supported")) &&
    !lower.includes("generatecontent is not supported")
  );
}

export interface ResolvedProxyInfo {
  rawUrl: string;
  normalizedGeminiBaseUrl: string;
  proxyKey: string;
  isSecondary: boolean;
}

export function normalizeGeminiProxyBaseUrl(rawUrl: string): string {
  let baseUrl = (rawUrl || "").trim();
  while (baseUrl.endsWith("/")) {
    baseUrl = baseUrl.slice(0, -1);
  }
  if (baseUrl.toLowerCase().endsWith("/v1beta")) {
    baseUrl = baseUrl.slice(0, -7);
  } else if (baseUrl.toLowerCase().endsWith("/v1")) {
    baseUrl = baseUrl.slice(0, -3);
  }
  while (baseUrl.endsWith("/")) {
    baseUrl = baseUrl.slice(0, -1);
  }
  return baseUrl;
}

export function resolveProxyEndpoint(
  settings: ApiConfig,
  category?: string
): ResolvedProxyInfo | null {
  if (settings.apiKeySource !== "proxy") return null;

  if (
    (category === "combat" || category === "economy") &&
    settings.proxyUrl2 &&
    settings.proxyUrl2.trim() !== ""
  ) {
    const rawUrl = settings.proxyUrl2.trim();
    return {
      rawUrl,
      normalizedGeminiBaseUrl: normalizeGeminiProxyBaseUrl(rawUrl),
      proxyKey: (settings.proxyKey2 || "").trim(),
      isSecondary: true,
    };
  }

  if (settings.proxyUrl && settings.proxyUrl.trim() !== "") {
    const rawUrl = settings.proxyUrl.trim();
    return {
      rawUrl,
      normalizedGeminiBaseUrl: normalizeGeminiProxyBaseUrl(rawUrl),
      proxyKey: (settings.proxyKey || "").trim(),
      isSecondary: false,
    };
  }

  return null;
}

export function buildOpenAiChatCompletionsUrls(rawUrl: string): string[] {
  let clean = (rawUrl || "").trim();
  while (clean.endsWith("/")) {
    clean = clean.slice(0, -1);
  }
  if (!clean) return [];

  const lower = clean.toLowerCase();
  if (lower.endsWith("/chat/completions")) {
    return [clean];
  }
  if (lower.endsWith("/v1beta/openai")) {
    return [`${clean}/chat/completions`];
  }
  if (lower.endsWith("/v1beta")) {
    const root = clean.slice(0, -7);
    return Array.from(new Set([`${root}/v1/chat/completions`, `${root}/chat/completions`]));
  }
  if (lower.endsWith("/v1")) {
    const root = clean.slice(0, -3);
    return Array.from(new Set([`${clean}/chat/completions`, `${root}/chat/completions`]));
  }
  return Array.from(new Set([`${clean}/v1/chat/completions`, `${clean}/chat/completions`]));
}

export function convertGeminiContentsToOpenAiMessages(
  contents: any[],
  systemInstruction?: any
): Array<{ role: "system" | "user" | "assistant"; content: any }> {
  const messages: Array<{ role: "system" | "user" | "assistant"; content: any }> = [];

  if (systemInstruction) {
    let sysText = "";
    if (typeof systemInstruction === "string") {
      sysText = systemInstruction;
    } else if (Array.isArray(systemInstruction.parts)) {
      sysText = systemInstruction.parts
        .map((p: any) => p?.text || "")
        .filter(Boolean)
        .join("\n");
    }
    if (sysText.trim()) {
      messages.push({ role: "system", content: sysText });
    }
  }

  const normalizedContents = Array.isArray(contents) ? contents : [];
  for (const turn of normalizedContents) {
    if (!turn) continue;
    const role: "user" | "assistant" = turn.role === "model" ? "assistant" : "user";
    const parts = Array.isArray(turn.parts) ? turn.parts : [];

    const hasInlineMedia = parts.some((p: any) => p?.inlineData?.data);
    if (!hasInlineMedia) {
      const text = parts
        .map((p: any) => (typeof p?.text === "string" ? p.text : ""))
        .filter(Boolean)
        .join("");
      if (text) {
        messages.push({ role, content: text });
      }
      continue;
    }

    const openAiParts: any[] = [];
    for (const p of parts) {
      if (typeof p?.text === "string" && p.text) {
        openAiParts.push({ type: "text", text: p.text });
      } else if (p?.inlineData?.data) {
        const mimeType = p.inlineData.mimeType || "image/png";
        openAiParts.push({
          type: "image_url",
          image_url: { url: `data:${mimeType};base64,${p.inlineData.data}` },
        });
      }
    }
    if (openAiParts.length > 0) {
      messages.push({ role, content: openAiParts });
    }
  }

  return messages;
}

export interface OpenAiProxyCallParams {
  proxyRawUrl: string;
  proxyKey?: string;
  modelName: string;
  contents: any[];
  config?: any;
  stream: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  omitReasoningEffort?: boolean;
  allowRetryWithoutReasoning?: boolean;
}

function buildOpenAiRequestBody(params: OpenAiProxyCallParams): Record<string, any> {
  const { modelName, contents, config, stream, omitReasoningEffort } = params;
  const messages = convertGeminiContentsToOpenAiMessages(
    contents,
    config?.systemInstruction
  );

  const body: Record<string, any> = {
    model: modelName,
    messages,
    stream,
    ...mapThinkingConfigToOpenAiFields(modelName, config, { omitReasoningEffort }),
  };

  if (typeof config?.temperature === "number") {
    body.temperature = config.temperature;
  }
  if (typeof config?.topP === "number") {
    body.top_p = config.topP;
  }
  if (typeof config?.maxOutputTokens === "number") {
    body.max_tokens = config.maxOutputTokens;
  }
  // OpenAI /v1 không chấp nhận trường responseSchema thuần Gemini; ánh xạ an toàn sang json_object
  if (config?.responseMimeType === "application/json") {
    body.response_format = { type: "json_object" };
  }

  return body;
}

function combineAbortAndTimeoutSignal(
  externalSignal?: AbortSignal,
  timeoutMs: number = 60000
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Timeout sau ${Math.round(timeoutMs / 1000)}s`));
  }, timeoutMs);

  const onExternalAbort = () => {
    controller.abort(new Error("AbortError"));
  };
  externalSignal?.addEventListener("abort", onExternalAbort);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

async function fetchOpenAiEndpointWithFallback(
  params: OpenAiProxyCallParams
): Promise<{ response: Response; cleanupTimeout: () => void }> {
  const urls = buildOpenAiChatCompletionsUrls(params.proxyRawUrl);
  if (urls.length === 0) {
    throw new Error("URL Proxy không hợp lệ.");
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (params.proxyKey) {
    headers["Authorization"] = `Bearer ${params.proxyKey}`;
    headers["x-goog-api-key"] = params.proxyKey;
  }

  const bodyJson = JSON.stringify(buildOpenAiRequestBody(params));
  let lastError: any = null;

  for (let i = 0; i < urls.length; i++) {
    const url = urls[i];
    const { signal, cleanup } = combineAbortAndTimeoutSignal(
      params.signal,
      params.timeoutMs || 60000
    );

    try {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: bodyJson,
        signal,
      });

      if (response.ok) {
        if (!params.stream) {
          // Với non-stream giữ cleanup cho tới khi đọc xong JSON hoặc giải phóng bởi caller
          return { response, cleanupTimeout: cleanup };
        }
        return { response, cleanupTimeout: cleanup };
      }

      const errText = await response.text().catch(() => "");
      cleanup();

      // If 404 on /v1/chat/completions, try the next candidate URL (e.g. /chat/completions)
      if (response.status === 404 && i < urls.length - 1) {
        lastError = new Error(errText || `HTTP 404 at ${url}`);
        continue;
      }

      const err: any = new Error(errText || `HTTP ${response.status} from proxy`);
      err.status = response.status;
      throw err;
    } catch (err: any) {
      cleanup();
      lastError = err;
      if (err?.message === "AbortError" || params.signal?.aborted) {
        throw err;
      }
      if (i === urls.length - 1) {
        throw err;
      }
    }
  }

  throw lastError || new Error("Không thể kết nối OpenAI proxy endpoint.");
}

export async function callProxyOpenAiUnary(
  params: Omit<OpenAiProxyCallParams, "stream">
): Promise<{
  text: string;
  candidates: any[];
}> {
  const executeUnaryOnce = async (
    callParams: Omit<OpenAiProxyCallParams, "stream">
  ) => {
    const { response, cleanupTimeout } = await fetchOpenAiEndpointWithFallback({
      ...callParams,
      stream: false,
    });

    try {
      const data = await response.json();
      if (data?.error) {
        const err: any = new Error(
          typeof data.error === "string"
            ? data.error
            : data.error?.message || JSON.stringify(data.error)
        );
        err.status = data.error?.code || 502;
        throw err;
      }

      const choice = data?.choices?.[0];
      const parsedDelta = parseOpenAiSseChunk(data);
      const contentText = parsedDelta.textDelta || choice?.message?.content || choice?.text || "";
      const reasoningText =
        parsedDelta.thoughtDelta ||
        choice?.message?.reasoning_content ||
        choice?.message?.reasoning ||
        "";

      if (!contentText) {
        const err: any = new Error(
          reasoningText
            ? `Model chỉ sinh nội dung suy nghĩ (${String(reasoningText).length} ký tự reasoning) mà không xuất chính văn.`
            : "Phản hồi /v1 non-stream kết thúc rỗng (không có content)."
        );
        err.isEmptyV1Stream = true;
        err.rawResponsePreview = JSON.stringify(data).slice(0, 1200);
        if (reasoningText) err.reasoningPreview = String(reasoningText).slice(0, 1500);
        throw err;
      }

      const parts: any[] = [];
      if (reasoningText) {
        parts.push({ thought: true, text: String(reasoningText) });
      }
      if (contentText) {
        parts.push({ text: String(contentText) });
      }

      return {
        text: String(contentText || ""),
        candidates: [
          {
            content: {
              role: "model",
              parts,
            },
          },
        ],
      };
    } finally {
      cleanupTimeout();
    }
  };

  try {
    return await executeUnaryOnce(params);
  } catch (err: any) {
    if (
      params.allowRetryWithoutReasoning &&
      !params.omitReasoningEffort &&
      !params.signal?.aborted &&
      isV1FallbackEligibleError(err)
    ) {
      console.warn(
        `[/v1 Unary Retry] Model ${params.modelName} thử lại bỏ qua reasoning_effort sau lỗi: ${err?.message || err}`
      );
      return await executeUnaryOnce({
        ...params,
        omitReasoningEffort: true,
        allowRetryWithoutReasoning: false,
      });
    }
    throw err;
  }
}

async function* streamProxyOpenAiChunksSingle(
  params: Omit<OpenAiProxyCallParams, "stream">
): AsyncGenerator<any, void, unknown> {
  const { response, cleanupTimeout } = await fetchOpenAiEndpointWithFallback({
    ...params,
    stream: true,
  });

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (!response.body || contentType.includes("application/json")) {
    try {
      const rawJsonText = await response.text();
      let data: any = null;
      try {
        data = JSON.parse(rawJsonText);
      } catch {
        const err: any = new Error(
          `Phản hồi /v1 không phải JSON hợp lệ (${rawJsonText.length} bytes).`
        );
        err.isEmptyV1Stream = true;
        err.rawResponsePreview = rawJsonText.slice(0, 1200);
        throw err;
      }

      if (data?.error) {
        const err: any = new Error(
          typeof data.error === "string"
            ? data.error
            : data.error?.message || JSON.stringify(data.error)
        );
        err.status = data.error?.code || 502;
        err.rawResponsePreview = rawJsonText.slice(0, 1200);
        throw err;
      }

      const parsedDelta = parseOpenAiSseChunk(data);
      const parts: any[] = [];
      if (parsedDelta.thoughtDelta) parts.push({ thought: true, text: parsedDelta.thoughtDelta });
      if (parsedDelta.textDelta) parts.push({ text: parsedDelta.textDelta });
      if (!parsedDelta.textDelta) {
        if (parsedDelta.finishReason === "content_filter" || parsedDelta.finishReason === "safety") {
          const err: any = new Error(
            `Phản hồi từ AI bị bộ lọc an toàn chặn (finish_reason: ${parsedDelta.finishReason}).`
          );
          err.rawResponsePreview = rawJsonText.slice(0, 1200);
          throw err;
        }
        if (parsedDelta.thoughtDelta) {
          const err: any = new Error(
            `Model chỉ sinh nội dung suy nghĩ (${parsedDelta.thoughtDelta.length} ký tự reasoning) mà không xuất chính văn.`
          );
          err.isEmptyV1Stream = true;
          err.reasoningPreview = parsedDelta.thoughtDelta.slice(0, 1500);
          err.rawResponsePreview = rawJsonText.slice(0, 1200);
          throw err;
        }
        const err: any = new Error(
          `Luồng phản hồi /v1 kết thúc rỗng (không có content${parsedDelta.finishReason ? `, finish_reason: ${parsedDelta.finishReason}` : ""}).`
        );
        err.isEmptyV1Stream = true;
        err.rawResponsePreview = rawJsonText.slice(0, 1200);
        throw err;
      }
      yield {
        text: parsedDelta.textDelta,
        candidates: [{ content: { role: "model", parts } }],
      };
      return;
    } finally {
      cleanupTimeout();
    }
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let receivedContentChars = 0;
  let receivedReasoningChars = 0;
  let reasoningPreview = "";
  let lastFinishReason: string | null = null;
  let totalBytesReceived = 0;
  let totalSseLines = 0;
  const rawLineSamples: string[] = [];
  let rawSampleChars = 0;
  const bareJsonLines: string[] = [];

  const recordRawSample = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    totalSseLines++;
    if (rawLineSamples.length < 12 && rawSampleChars < 1200) {
      const clipped = trimmed.slice(0, 1200 - rawSampleChars);
      rawLineSamples.push(clipped);
      rawSampleChars += clipped.length;
    }
  };

  const buildRawPreview = (): string => {
    const joined = rawLineSamples.join("\n");
    if (joined) return joined.slice(0, 1200);
    return `(0 bytes thực nhận từ /v1, HTTP ${response.status}, Content-Type: ${contentType || "unknown"})`;
  };

  const parseJsonObjToChunk = (parsed: any): any | null => {
    const { textDelta, thoughtDelta, finishReason, chunkError } = parseOpenAiSseChunk(parsed);
    if (chunkError) {
      const err: any = new Error(chunkError.message);
      err.status = chunkError.code || 502;
      err.rawResponsePreview = buildRawPreview();
      if (reasoningPreview) {
        err.reasoningPreview = reasoningPreview;
      }
      throw err;
    }

    if (finishReason) {
      lastFinishReason = finishReason;
    }

    const parts: any[] = [];
    if (thoughtDelta) {
      receivedReasoningChars += thoughtDelta.length;
      if (reasoningPreview.length < 1500) {
        reasoningPreview += thoughtDelta.slice(0, 1500 - reasoningPreview.length);
      }
      parts.push({ thought: true, text: thoughtDelta });
    }
    if (textDelta) {
      receivedContentChars += textDelta.length;
      parts.push({ text: textDelta });
    }

    if (parts.length > 0) {
      return {
        text: textDelta,
        candidates: [{ content: { role: "model", parts } }],
      };
    }
    return null;
  };

  const processSseLine = (rawLine: string): any | null => {
    const trimmed = rawLine.trim();
    if (!trimmed) return null;
    recordRawSample(trimmed);

    if (trimmed.startsWith("data:")) {
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") return null;
      try {
        const parsed = JSON.parse(payload);
        return parseJsonObjToChunk(parsed);
      } catch {
        return null;
      }
    }

    // Bỏ qua SSE control lines (event:, id:, retry:, comment :)
    if (
      trimmed.startsWith("event:") ||
      trimmed.startsWith("id:") ||
      trimmed.startsWith("retry:") ||
      trimmed.startsWith(":")
    ) {
      return null;
    }

    // Fallback: xử lý JSON trần (NDJSON hoặc error JSON không có tiền tố data:)
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        return parseJsonObjToChunk(parsed);
      } catch {
        bareJsonLines.push(trimmed);
        return null;
      }
    }

    bareJsonLines.push(trimmed);
    return null;
  };

  try {
    while (true) {
      if (params.signal?.aborted) {
        throw new Error("AbortError");
      }
      const { done, value } = await reader.read();
      if (done) {
        const tail = decoder.decode();
        if (tail) buffer += tail;
        break;
      }

      if (value && value.length > 0) {
        totalBytesReceived += value.length;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || "";

      for (const line of lines) {
        const chunkOut = processSseLine(line);
        if (chunkOut) {
          yield chunkOut;
        }
      }
    }

    if (buffer.trim()) {
      const tailChunk = processSseLine(buffer);
      if (tailChunk) {
        yield tailChunk;
      }
    }

    // Nếu proxy trả về JSON nhiều dòng không có tiền tố data:, thử parse ghép cuối luồng
    if (receivedContentChars === 0 && bareJsonLines.length > 0) {
      const combinedBare = bareJsonLines.join("\n").trim();
      if (combinedBare.startsWith("{") || combinedBare.startsWith("[")) {
        try {
          const parsedCombined = JSON.parse(combinedBare);
          const list = Array.isArray(parsedCombined) ? parsedCombined : [parsedCombined];
          for (const item of list) {
            const chunkOut = parseJsonObjToChunk(item);
            if (chunkOut) {
              yield chunkOut;
            }
          }
        } catch {
          // Không phải JSON hoàn chỉnh -> vẫn giữ trong rawLineSamples để báo chẩn đoán
        }
      }
    }

    if (receivedContentChars === 0) {
      const rawPreview = buildRawPreview();
      if (lastFinishReason === "content_filter" || lastFinishReason === "safety") {
        const err: any = new Error(
          `Phản hồi từ AI bị bộ lọc an toàn chặn (finish_reason: ${lastFinishReason}).`
        );
        err.rawResponsePreview = rawPreview;
        throw err;
      }
      if (receivedReasoningChars > 0) {
        const err: any = new Error(
          `Model chỉ sinh nội dung suy nghĩ (${receivedReasoningChars} ký tự reasoning) mà không xuất chính văn.`
        );
        err.isEmptyV1Stream = true;
        err.reasoningPreview = reasoningPreview;
        err.rawResponsePreview = rawPreview;
        throw err;
      }
      const err: any = new Error(
        `Luồng phản hồi /v1 kết thúc rỗng (không có content${lastFinishReason ? `, finish_reason: ${lastFinishReason}` : ""}, ${totalBytesReceived} bytes, ${totalSseLines} dòng).`
      );
      err.isEmptyV1Stream = true;
      err.receivedBytes = totalBytesReceived;
      err.rawResponsePreview = rawPreview;
      throw err;
    }
  } finally {
    cleanupTimeout();
    try {
      reader.releaseLock();
    } catch (_) {}
  }
}

export async function* streamProxyOpenAiChunks(
  params: Omit<OpenAiProxyCallParams, "stream">
): AsyncGenerator<any, void, unknown> {
  let yieldedAnyContent = false;
  try {
    for await (const chunk of streamProxyOpenAiChunksSingle(params)) {
      if (chunk?.text) {
        yieldedAnyContent = true;
      }
      yield chunk;
    }
  } catch (err: any) {
    if (
      !yieldedAnyContent &&
      params.allowRetryWithoutReasoning &&
      !params.omitReasoningEffort &&
      !params.signal?.aborted &&
      isV1FallbackEligibleError(err)
    ) {
      console.warn(
        `[/v1 Stream Retry] Model ${params.modelName} thử lại bỏ qua reasoning_effort sau lỗi: ${err?.message || err}`
      );
      for await (const retryChunk of streamProxyOpenAiChunksSingle({
        ...params,
        omitReasoningEffort: true,
        allowRetryWithoutReasoning: false,
      })) {
        yield retryChunk;
      }
      return;
    }
    throw err;
  }
}
