export interface CoreJsonResult {
  status: number;
  body: Record<string, any>;
}

export interface CoreMediaResult {
  status: number;
  contentType: string;
  data?: ArrayBuffer;
  errorText?: string;
}

export interface LatentMoeGenerateCorePayload {
  prompt?: unknown;
  negativePrompt?: unknown;
  latentApiKey?: unknown;
  resolution?: unknown;
  steps?: unknown;
  sampler?: unknown;
  scheduler?: unknown;
  seed?: unknown;
  endpointBaseUrl?: unknown;
  idempotencyKey?: unknown;
}

export const DEFAULT_LATENT_MOE_BASE_URL = "https://latent.moe";

const LATENT_PROXY_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function buildUpstreamHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "User-Agent": LATENT_PROXY_USER_AGENT,
    "Accept-Language": "en-US,en;q=0.9,vi;q=0.8",
    ...extra,
  };
}

export function isCloudflareChallengeText(rawText: string): boolean {
  const sample = (rawText || "").slice(0, 4000);
  return /_cf_chl_opt|__cf_chl_|<title>\s*Just a moment\.\.\.\s*<\/title>|challenge-platform|Enable JavaScript and cookies to continue/i.test(
    sample
  );
}

export function resolveLatentMoeBaseUrl(rawBaseUrl: unknown): string {
  const trimmed = String(rawBaseUrl || "").trim().replace(/\/+$/, "");
  if (!trimmed || /latrongtent\.moe/i.test(trimmed)) {
    return DEFAULT_LATENT_MOE_BASE_URL;
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return DEFAULT_LATENT_MOE_BASE_URL;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return DEFAULT_LATENT_MOE_BASE_URL;
  }
}

export function stripLatentPromptAudits(rawPrompt: string): string {
  return String(rawPrompt || "")
    .replace(/<audit_log>[\s\S]*?<\/audit_log>/gi, " ")
    .replace(/<audit_log>[\s\S]*$/gi, " ")
    .replace(/\[(?:Words|Progress|Audit)\s*:[^\]]*?Status\s*:\s*(?:Insufficient|Sufficient)[^\]]*?\]/gi, " ")
    .replace(/<\/?audit_log[^>]*>/gi, " ")
    .replace(/\s*\n+\s*/g, ", ")
    .replace(/,\s*,+/g, ", ")
    .replace(/\s{2,}/g, " ")
    .replace(/^[,\s]+|[,\s]+$/g, "")
    .trim();
}

function safeParseUpstreamJson(rawText: string): {
  parsed: any;
  isHtml: boolean;
  isCloudflareChallenge: boolean;
} {
  const trimmed = (rawText || "").trim();
  const isHtml = /^<!doctype/i.test(trimmed) || /^<html/i.test(trimmed) || trimmed.startsWith("<");
  const isCloudflareChallenge = isHtml && isCloudflareChallengeText(trimmed);
  if (!trimmed || isHtml) {
    return { parsed: null, isHtml, isCloudflareChallenge };
  }
  try {
    return { parsed: JSON.parse(trimmed), isHtml: false, isCloudflareChallenge: false };
  } catch {
    return { parsed: { rawText: trimmed.slice(0, 500) }, isHtml: false, isCloudflareChallenge: false };
  }
}

function formatUpstreamHtmlError(
  baseUrl: string,
  status: number,
  isCloudflareChallenge: boolean
): string {
  if (isCloudflareChallenge) {
    return (
      `Cloudflare trên ${baseUrl} đang chặn IP máy chủ proxy (HTTP ${status} - Managed Challenge). ` +
      `Hãy thử gọi trực tiếp từ trình duyệt hoặc mở ${baseUrl} trên tab trình duyệt để vượt xác minh.`
    );
  }
  return `Máy chủ ${baseUrl} trả về trang HTML (HTTP ${status}) thay vì JSON.`;
}

export async function handleLatentMoeGenerateCore(
  body: LatentMoeGenerateCorePayload
): Promise<CoreJsonResult> {
  const {
    prompt,
    negativePrompt,
    latentApiKey,
    resolution = "portrait",
    steps = 8,
    sampler = "euler",
    scheduler = "sgm_uniform",
    seed,
    endpointBaseUrl = DEFAULT_LATENT_MOE_BASE_URL,
    idempotencyKey,
  } = body || {};

  if (!latentApiKey || !String(latentApiKey).trim()) {
    return { status: 400, body: { success: false, error: "Latent.moe API Key chưa được cung cấp." } };
  }
  if (!prompt || !String(prompt).trim()) {
    return { status: 400, body: { success: false, error: "Prompt tạo ảnh không được để trống." } };
  }

  const cleanedPromptForLatent = stripLatentPromptAudits(String(prompt));
  if (!cleanedPromptForLatent) {
    return { status: 400, body: { success: false, error: "Prompt tạo ảnh sau khi xóa audit đang bị trống." } };
  }

  const baseUrl = resolveLatentMoeBaseUrl(endpointBaseUrl);
  const clampedSteps = Math.min(12, Math.max(8, Number(steps) || 8));
  const payload: Record<string, any> = {
    prompt: cleanedPromptForLatent.slice(0, 1600),
    resolution: ["square", "portrait", "landscape"].includes(String(resolution))
      ? String(resolution)
      : "portrait",
    steps: clampedSteps,
    sampler: ["euler", "res_multistep", "er_sde"].includes(String(sampler))
      ? String(sampler)
      : "euler",
    scheduler: ["sgm_uniform", "beta", "beta57", "linear_quadratic"].includes(String(scheduler))
      ? String(scheduler)
      : "sgm_uniform",
  };

  if (negativePrompt && String(negativePrompt).trim()) {
    payload.negativePrompt = String(negativePrompt).trim().slice(0, 2000);
  }
  if (seed !== undefined && seed !== null && seed !== "") {
    const parsedSeed = Number(seed);
    if (Number.isInteger(parsedSeed) && parsedSeed >= 0) {
      payload.seed = parsedSeed;
    }
  }

  const headers = buildUpstreamHeaders({
    Authorization: `Bearer ${String(latentApiKey).trim()}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  });
  if (idempotencyKey && String(idempotencyKey).trim()) {
    headers["Idempotency-Key"] = String(idempotencyKey).trim().slice(0, 200);
  }

  const startTime = Date.now();
  try {
    const latentResponse = await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });

    const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
    const rawText = await latentResponse.text();
    const { parsed, isHtml, isCloudflareChallenge } = safeParseUpstreamJson(rawText);

    console.log(
      `Latent.moe POST /api/generate : ${durationSec}s : status ${latentResponse.status} : services/backend/latentMoeCore.ts`
    );

    if (latentResponse.ok && parsed && !isHtml) {
      return {
        status: latentResponse.status,
        body: {
          success: true,
          job: parsed,
        },
      };
    }

    const detail = isHtml
      ? formatUpstreamHtmlError(baseUrl, latentResponse.status, isCloudflareChallenge)
      : parsed?.message || parsed?.error || rawText.slice(0, 300) || `HTTP ${latentResponse.status}`;

    return {
      status: latentResponse.ok ? 502 : latentResponse.status,
      body: {
        success: false,
        code: isCloudflareChallenge ? "CLOUDFLARE_CHALLENGE" : undefined,
        error: `Lỗi từ Latent.moe (${latentResponse.status}): ${detail}`,
        details: parsed,
      },
    };
  } catch (error: any) {
    const causeMsg = error?.cause?.message || error?.message || "Lỗi kết nối Latent.moe";
    console.error("Latent.moe Proxy Error:", causeMsg);
    return {
      status: 502,
      body: {
        success: false,
        error: `Không thể kết nối tới ${baseUrl}/api/generate: ${causeMsg}`,
      },
    };
  }
}

export async function handleLatentMoeStatusCore(
  jobId: string,
  latentApiKey: string,
  rawBaseUrl?: unknown
): Promise<CoreJsonResult> {
  const trimmedKey = String(latentApiKey || "").trim();
  if (!trimmedKey) {
    return { status: 400, body: { error: "Thiếu Latent.moe API Key." } };
  }
  if (!jobId) {
    return { status: 400, body: { error: "Thiếu Job ID." } };
  }

  const baseUrl = resolveLatentMoeBaseUrl(rawBaseUrl);
  try {
    const pollRes = await fetch(`${baseUrl}/api/generate/${encodeURIComponent(jobId)}`, {
      method: "GET",
      headers: buildUpstreamHeaders({
        Authorization: `Bearer ${trimmedKey}`,
        Accept: "application/json",
      }),
    });
    const rawText = await pollRes.text();
    const { parsed, isHtml, isCloudflareChallenge } = safeParseUpstreamJson(rawText);

    if (!pollRes.ok || isHtml || !parsed) {
      const detail = isHtml
        ? formatUpstreamHtmlError(baseUrl, pollRes.status, isCloudflareChallenge)
        : parsed?.message || parsed?.error || `HTTP ${pollRes.status}`;
      return {
        status: pollRes.ok ? 502 : pollRes.status,
        body: {
          error: detail,
          code: isCloudflareChallenge ? "CLOUDFLARE_CHALLENGE" : undefined,
        },
      };
    }
    return { status: 200, body: parsed };
  } catch (error: any) {
    const causeMsg = error?.cause?.message || error?.message || "Lỗi kiểm tra trạng thái job";
    return { status: 502, body: { error: causeMsg } };
  }
}

export async function handleLatentMoeCapacityCore(
  latentApiKey: string,
  rawBaseUrl?: unknown
): Promise<CoreJsonResult> {
  const trimmedKey = String(latentApiKey || "").trim();
  if (!trimmedKey) {
    return { status: 400, body: { error: "Thiếu Latent.moe API Key." } };
  }

  const baseUrl = resolveLatentMoeBaseUrl(rawBaseUrl);
  try {
    const capRes = await fetch(`${baseUrl}/api/generate/status`, {
      method: "GET",
      headers: buildUpstreamHeaders({
        Authorization: `Bearer ${trimmedKey}`,
        Accept: "application/json",
      }),
    });
    const rawText = await capRes.text();
    const { parsed, isHtml, isCloudflareChallenge } = safeParseUpstreamJson(rawText);

    if (isHtml || !parsed) {
      const detail = isHtml
        ? formatUpstreamHtmlError(baseUrl, capRes.status, isCloudflareChallenge)
        : `Không đọc được trạng thái worker từ ${baseUrl} (HTTP ${capRes.status}).`;
      return {
        status: capRes.ok ? 502 : capRes.status,
        body: {
          error: detail,
          code: isCloudflareChallenge ? "CLOUDFLARE_CHALLENGE" : undefined,
        },
      };
    }
    return { status: capRes.status, body: parsed };
  } catch (error: any) {
    return {
      status: 502,
      body: { error: error?.cause?.message || error?.message || "Lỗi kiểm tra worker" },
    };
  }
}

export async function handleLatentMoeMediaCore(
  artworkId: string,
  latentApiKey: string,
  rawBaseUrl?: unknown
): Promise<CoreMediaResult> {
  if (!artworkId) {
    return { status: 400, contentType: "text/plain; charset=utf-8", errorText: "Thiếu Artwork ID." };
  }
  const baseUrl = resolveLatentMoeBaseUrl(rawBaseUrl);

  try {
    const headers = buildUpstreamHeaders({
      Accept: "image/avif,image/webp,image/apng,image/png,image/*,*/*;q=0.8",
    });
    const trimmedKey = String(latentApiKey || "").trim();
    if (trimmedKey) {
      headers.Authorization = `Bearer ${trimmedKey}`;
    }

    const mediaRes = await fetch(`${baseUrl}/api/media/${encodeURIComponent(artworkId)}`, {
      method: "GET",
      headers,
    });

    const contentType = mediaRes.headers.get("content-type") || "image/png";
    const isHtmlContent = contentType.toLowerCase().includes("text/html");

    if (!mediaRes.ok || isHtmlContent) {
      const errText = await mediaRes.text().catch(() => "");
      const isCf = isCloudflareChallengeText(errText);
      const cleanErr = isCf
        ? `Cloudflare chặn IP server proxy khi tải ảnh từ ${baseUrl} (HTTP ${mediaRes.status}).`
        : isHtmlContent
          ? `Máy chủ ${baseUrl} trả về HTML thay vì ảnh (HTTP ${mediaRes.status}).`
          : errText.slice(0, 300) || `Failed to load media (${mediaRes.status})`;
      return {
        status: mediaRes.ok ? 502 : mediaRes.status,
        contentType: "text/plain; charset=utf-8",
        errorText: cleanErr,
      };
    }

    const data = await mediaRes.arrayBuffer();
    return {
      status: 200,
      contentType,
      data,
    };
  } catch (error: any) {
    return {
      status: 502,
      contentType: "text/plain; charset=utf-8",
      errorText: error?.cause?.message || error?.message || "Media proxy error",
    };
  }
}
