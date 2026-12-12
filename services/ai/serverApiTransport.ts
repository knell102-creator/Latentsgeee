import { ApiConfig } from "../../types";
import { ContentEmbedding, GenerateContentResponse } from "../../types/geminiShared";

export interface ServerProxyTransportConfig {
  proxyUrl?: string;
  proxyKey?: string;
}

function getServerApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    return "";
  }
  const port = (typeof process !== "undefined" && process.env?.PORT) || "3000";
  return `http://127.0.0.1:${port}`;
}

export function resolveProxyTransportConfig(
  settings: ApiConfig,
  category?: string
): ServerProxyTransportConfig {
  const isProxy = settings.apiKeySource === "proxy";
  if (!isProxy) {
    return {};
  }

  if (
    (category === "combat" || category === "economy") &&
    settings.proxyUrl2 &&
    settings.proxyUrl2.trim() !== ""
  ) {
    return {
      proxyUrl: settings.proxyUrl2.trim(),
      proxyKey: settings.proxyKey2 || "",
    };
  }

  if (settings.proxyUrl && settings.proxyUrl.trim() !== "") {
    return {
      proxyUrl: settings.proxyUrl.trim(),
      proxyKey: settings.proxyKey || "",
    };
  }

  return {};
}

async function parseErrorResponse(res: Response): Promise<Error> {
  let message = `HTTP ${res.status} ${res.statusText}`;
  let status = res.status;
  try {
    const text = await res.text();
    if (text) {
      try {
        const parsed = JSON.parse(text);
        message = parsed?.error?.message || parsed?.error || parsed?.message || text;
        if (typeof parsed?.status === "number") status = parsed.status;
        else if (typeof parsed?.error?.code === "number") status = parsed.error.code;
      } catch {
        message = text;
      }
    }
  } catch {
    // ignore read error
  }
  const err: any = new Error(message);
  err.status = status;
  return err;
}

function extractFunctionCallsFromCandidates(candidates?: any[]): any[] | undefined {
  const parts = candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return undefined;
  const calls = parts
    .filter((p: any) => p?.functionCall)
    .map((p: any) => p.functionCall);
  return calls.length > 0 ? calls : undefined;
}

export async function serverGenerateContent(params: {
  model: string;
  contents: any;
  config?: any;
  apiKey?: string;
  proxyUrl?: string;
  proxyKey?: string;
  signal?: AbortSignal;
}): Promise<GenerateContentResponse> {
  const baseUrl = getServerApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/gemini/unified/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: params.model,
      contents: params.contents,
      config: params.config,
      apiKey: params.apiKey,
      proxyUrl: params.proxyUrl,
      proxyKey: params.proxyKey,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  const data = await res.json();
  return {
    text: data?.text ?? "",
    candidates: data?.candidates ?? [],
    functionCalls: data?.functionCalls ?? extractFunctionCallsFromCandidates(data?.candidates),
    groundingMetadata: data?.groundingMetadata ?? undefined,
    usageMetadata: data?.usageMetadata ?? undefined,
  };
}

export async function serverGenerateContentStream(params: {
  model: string;
  contents: any;
  config?: any;
  apiKey?: string;
  proxyUrl?: string;
  proxyKey?: string;
  signal?: AbortSignal;
}): Promise<AsyncIterable<GenerateContentResponse>> {
  const baseUrl = getServerApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/gemini/unified/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: params.model,
      contents: params.contents,
      config: params.config,
      apiKey: params.apiKey,
      proxyUrl: params.proxyUrl,
      proxyKey: params.proxyKey,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (!res.body) {
    throw new Error("Stream response body is unavailable.");
  }

  const reader = res.body.getReader();

  return (async function* () {
    const decoder = new TextDecoder("utf-8");
    let buffer = "";

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

        let separatorIdx: number;
        while ((separatorIdx = buffer.indexOf("\n\n")) !== -1) {
          const rawEvent = buffer.slice(0, separatorIdx);
          buffer = buffer.slice(separatorIdx + 2);

          if (!rawEvent.trim()) continue;

          const lines = rawEvent.split("\n");
          let eventName = "message";
          const dataLines: string[] = [];

          for (const line of lines) {
            if (line.startsWith(":")) continue;
            if (line.startsWith("event:")) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith("data:")) {
              dataLines.push(line.slice(5).trimStart());
            }
          }

          if (dataLines.length === 0) continue;
          const payloadStr = dataLines.join("\n").trim();

          if (payloadStr === "[DONE]") {
            return;
          }

          if (eventName === "error") {
            let errMsg = payloadStr;
            let errStatus = 500;
            try {
              const parsed = JSON.parse(payloadStr);
              errMsg = parsed?.error || errMsg;
              if (typeof parsed?.status === "number") errStatus = parsed.status;
            } catch {
              // keep raw text
            }
            const err: any = new Error(errMsg);
            err.status = errStatus;
            throw err;
          }

          try {
            const parsedChunk = JSON.parse(payloadStr);
            yield parsedChunk as GenerateContentResponse;
          } catch (parseErr) {
            console.warn("[serverApiTransport] Failed to parse SSE JSON chunk:", parseErr);
          }
        }
      }

      if (buffer.trim()) {
        const lines = buffer.split("\n");
        const dataLines = lines
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart());
        const payloadStr = dataLines.join("\n").trim();
        if (payloadStr && payloadStr !== "[DONE]") {
          try {
            yield JSON.parse(payloadStr) as GenerateContentResponse;
          } catch {
            // ignore trailing incomplete fragment
          }
        }
      }
    } finally {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel errors
      }
    }
  })();
}

export async function serverEmbedContent(params: {
  model: string;
  contents: any;
  apiKey?: string;
}): Promise<{ embeddings: ContentEmbedding[] }> {
  const baseUrl = getServerApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/gemini/unified/embed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.json();
}

export async function serverCountTokens(params: {
  model: string;
  contents: any;
  apiKey?: string;
  proxyUrl?: string;
  proxyKey?: string;
}): Promise<{ totalTokens: number }> {
  const baseUrl = getServerApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/gemini/unified/count-tokens`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.json();
}

export async function serverListModels(params: {
  apiKey?: string;
  proxyUrl?: string;
  proxyKey?: string;
}): Promise<{
  models: {
    id: string;
    name: string;
    displayName?: string;
    supportedGenerationMethods?: string[];
  }[];
}> {
  const baseUrl = getServerApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/gemini/unified/models`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.json();
}

export async function serverGenerateImage(params: {
  prompt: string;
  model: string;
  aspectRatio?: string;
  apiKey?: string;
  proxyUrl?: string;
  proxyKey?: string;
}): Promise<{ imageData: string | null; modelUsed?: string }> {
  const baseUrl = getServerApiBaseUrl();
  const res = await fetch(`${baseUrl}/api/gemini/unified/generate-image`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  return res.json();
}
