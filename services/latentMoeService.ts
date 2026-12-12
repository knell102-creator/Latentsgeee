import { executeSharedStream, SharedExecutionMetadata } from './ai/sharedStreamEngine';
import { removeTuongThanTag } from '../utils/xmlSanitizerUtils';
import { stripImagePromptAudits } from './imagePromptStreamService';
import { parseJsonResponseSafely } from '../utils/apiResponseParser';

const DEFAULT_LATENT_BASE_URL = 'https://latent.moe';

export function normalizeLatentMoeBaseUrl(rawBaseUrl?: string): string {
  const trimmed = String(rawBaseUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed || /latrongtent\.moe/i.test(trimmed)) {
    return DEFAULT_LATENT_BASE_URL;
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return DEFAULT_LATENT_BASE_URL;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return DEFAULT_LATENT_BASE_URL;
  }
}

export function resolveLatentMoeApiEndpoint(subPath: string): string {
  const cleanSubPath = subPath.replace(/^\/+/, '');
  if (
    typeof window !== 'undefined' &&
    window.location.hostname.includes('netlify.app')
  ) {
    return `/.netlify/functions/latent-moe/${cleanSubPath}`;
  }
  return `/api/latent-moe/${cleanSubPath}`;
}

export function getLatentMoeMediaUrl(
  artworkId: string,
  latentApiKey: string,
  endpointBaseUrl = DEFAULT_LATENT_BASE_URL
): string {
  const basePath = resolveLatentMoeApiEndpoint(`media/${encodeURIComponent(artworkId)}`);
  return `${basePath}?key=${encodeURIComponent(latentApiKey.trim())}&baseUrl=${encodeURIComponent(
    normalizeLatentMoeBaseUrl(endpointBaseUrl)
  )}`;
}

export function getLatentMoeDirectMediaUrl(
  artworkId: string,
  endpointBaseUrl = DEFAULT_LATENT_BASE_URL,
  size: 'preview' | 'original' = 'preview'
): string {
  const baseUrl = normalizeLatentMoeBaseUrl(endpointBaseUrl);
  return `${baseUrl}/api/media/${encodeURIComponent(artworkId)}?size=${size}`;
}

function createIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  return `lat-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isCloudflareChallengeHtml(rawText: string): boolean {
  const sample = (rawText || '').slice(0, 4000);
  return /_cf_chl_opt|__cf_chl_|<title>\s*Just a moment\.\.\.\s*<\/title>|challenge-platform|Enable JavaScript and cookies to continue/i.test(
    sample
  );
}

async function readUpstreamResponseSafely(response: Response): Promise<{
  ok: boolean;
  status: number;
  isHtml: boolean;
  isCloudflareChallenge: boolean;
  parsed: any;
  rawText: string;
}> {
  const rawText = await response.text();
  const trimmed = (rawText || '').trim();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const isHtml =
    /^<!doctype/i.test(trimmed) ||
    /^<html/i.test(trimmed) ||
    (trimmed.startsWith('<') && !trimmed.startsWith('{') && !trimmed.startsWith('[')) ||
    contentType.includes('text/html');
  const isCloudflareChallenge = isHtml && isCloudflareChallengeHtml(trimmed);

  if (!trimmed || isHtml) {
    return {
      ok: response.ok,
      status: response.status,
      isHtml,
      isCloudflareChallenge,
      parsed: null,
      rawText,
    };
  }

  try {
    return {
      ok: response.ok,
      status: response.status,
      isHtml: false,
      isCloudflareChallenge: false,
      parsed: JSON.parse(trimmed),
      rawText,
    };
  } catch {
    return {
      ok: response.ok,
      status: response.status,
      isHtml: false,
      isCloudflareChallenge: false,
      parsed: null,
      rawText,
    };
  }
}

export interface RefinePromptCallbacks {
  onChunk: (chunk: string) => void;
  onReset?: () => void;
  onMetadata?: (metadata: SharedExecutionMetadata) => void;
}

export interface LatentMoeGenerateParams {
  prompt: string;
  negativePrompt?: string;
  latentApiKey: string;
  resolution: 'square' | 'portrait' | 'landscape';
  steps: number;
  sampler: 'euler' | 'res_multistep' | 'er_sde';
  scheduler: 'sgm_uniform' | 'beta' | 'beta57' | 'linear_quadratic';
  seed?: number;
  endpointBaseUrl?: string;
}

export interface LatentMoeJob {
  id: string;
  status: 'queued' | 'leased' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  prompt: string;
  negativePrompt?: string | null;
  seed: number;
  width: number;
  height: number;
  steps: number;
  sampler?: string;
  scheduler?: string;
  resolution?: string | null;
  progress?: number | null;
  errorCode?: string | null;
  artworkId?: string | null;
  queuePosition?: number;
  createdAt: string;
}

export const DEFAULT_LATENT_QUALITY_TAGS =
  'highres, masterpiece, best quality, ultra-detailed, (semi-realistic:1.3), 2.5d, realistic skin texture, volumetric lighting,';

export const DEFAULT_LATENT_NEGATIVE_PROMPT =
  'cheongsam, qipao, china dress, thigh-slit qipao, tangzhuang, changshan, mandarin collar, frog buttons, chinese jacket, martial arts uniform, kung fu outfit, modern military uniform, modern clothes, western clothes, huge breasts, gigantic breasts, massive breasts, oversized breasts, muscular female, defined female muscles, visible abs, toned abs, six-pack, ripped female, sinewy, 2d, anime, manga, flat color, cel shading, comic, monochrome, lowres, bad anatomy, bad hands, extra digits, fewer digits, fused fingers, mutated genitalia, extra limbs, distorted face, text, speech bubble, watermark, signature, blurry, worst quality, low quality, messy drawing, poorly drawn hands, poorly drawn feet, poorly drawn face, too many fingers, broken anatomy, floating limbs, deformed, disfigured, ugly, amputee, 3d, cgi, photorealistic, realistic, western comic style, fused characters, merged bodies, duplicate character, cloned character, same face twice, jpeg artifacts, extra fingers, mutated hands, 3d render, unreal engine 5, green color, green theme, flat shading, artist name, grayscale, bad proportions, missing fingers, missing limbs, out of frame, username';

/**
 * Dùng chính cơ chế executeSharedStream của Chatbot Sandbox để gọi Gemini tinh chỉnh prompt nghệ thuật.
 * Tự động kế thừa Nguồn API (System / User Key Revolver / Proxy 1-2), giao thức (/v1 hoặc /v1beta),
 * hàng đợi globalApiQueue, apiRunningService và chuỗi fallback model.
 */
export async function streamRefinePromptWithChatbotEngine(
  userRequest: string,
  selectedModel: string,
  callbacks: RefinePromptCallbacks,
  signal?: AbortSignal
): Promise<{ refinedPrompt: string; metadata?: SharedExecutionMetadata }> {
  const systemInstruction = `
<quy_tac_tinh_chinh_prompt_anh>
================
1. Bạn là chuyên gia viết prompt tạo ảnh AI (Stable Diffusion / Danbooru / Latent.moe).
2. Chuyển đổi mô tả của người dùng thành MỘT đoạn prompt tiếng Anh chi tiết, giàu tính nghệ thuật, tập trung vào chủ thể, ánh sáng, bố cục, phong cách, chất liệu và chất lượng (masterpiece, best quality, absurdres, detailed lighting...).
3. CHỈ trả về duy nhất nội dung prompt tiếng Anh (tối đa 1800 ký tự). KHÔNG thêm giải thích, KHÔNG bọc markdown, KHÔNG dùng thẻ XML, KHÔNG thêm lời mở đầu hay kết thúc.
================
</quy_tac_tinh_chinh_prompt_anh>
`.trim();

  const prompt = `
<user_input>
User Input Mới Nhất: "${userRequest}"
</user_input>

Hãy viết lại mô tả trên thành một prompt tiếng Anh hoàn chỉnh để gửi tới Latent.moe tạo ảnh:
`.trim();

  let capturedMeta: SharedExecutionMetadata | undefined;

  const result = await executeSharedStream({
    category: 'main',
    overrideModel: selectedModel || undefined,
    purpose: 'Tinh chỉnh prompt tạo ảnh Latent.moe',
    callerFile: 'services/latentMoeService.ts',
    contents: [
      {
        role: 'user',
        parts: [{ text: prompt }],
      },
    ],
    systemInstruction,
    useGoogleSearch: false,
    enableSearchFallbackToText: true,
    priority: 0,
    signal,
    forceZeroBudgetDefault: true,
    payloadPreview: JSON.stringify({
      model: selectedModel,
      promptPreview: userRequest.slice(0, 120),
    }),
    onReset: () => {
      callbacks.onReset?.();
    },
    onRawChunk: (chunk: any) => {
      if (chunk?.__streamEndResponse) return;
      const chunkText = removeTuongThanTag(chunk?.text || '');
      if (chunkText) {
        callbacks.onChunk(chunkText);
      }
    },
    onMetadata: (meta) => {
      capturedMeta = meta;
      callbacks.onMetadata?.(meta);
    },
  });

  const cleanText = removeTuongThanTag(result.fullText)
    .replace(/^```[\w]*\n?/i, '')
    .replace(/```$/i, '')
    .replace(/^["']|["']$/g, '')
    .trim();

  if (!cleanText) {
    throw new Error('Gemini không trả về nội dung prompt.');
  }

  return { refinedPrompt: cleanText, metadata: capturedMeta };
}

function buildDirectLatentGenerateBody(params: LatentMoeGenerateParams, sanitizedPrompt: string): Record<string, any> {
  const clampedSteps = Math.min(12, Math.max(8, Number(params.steps) || 8));
  const payload: Record<string, any> = {
    prompt: sanitizedPrompt.slice(0, 1600),
    resolution: ['square', 'portrait', 'landscape'].includes(String(params.resolution))
      ? String(params.resolution)
      : 'portrait',
    steps: clampedSteps,
    sampler: ['euler', 'res_multistep', 'er_sde'].includes(String(params.sampler))
      ? String(params.sampler)
      : 'euler',
    scheduler: ['sgm_uniform', 'beta', 'beta57', 'linear_quadratic'].includes(String(params.scheduler))
      ? String(params.scheduler)
      : 'sgm_uniform',
  };
  if (params.negativePrompt && params.negativePrompt.trim()) {
    payload.negativePrompt = params.negativePrompt.trim().slice(0, 2000);
  }
  if (params.seed !== undefined && params.seed !== null) {
    const parsedSeed = Number(params.seed);
    if (Number.isInteger(parsedSeed) && parsedSeed >= 0) {
      payload.seed = parsedSeed;
    }
  }
  return payload;
}

export async function submitLatentMoeGeneration(params: LatentMoeGenerateParams): Promise<LatentMoeJob> {
  const sanitizedPrompt = stripImagePromptAudits(params.prompt);
  if (!params.latentApiKey || !params.latentApiKey.trim()) {
    throw new Error('Latent.moe API Key chưa được cung cấp.');
  }
  if (!sanitizedPrompt) {
    throw new Error('Prompt tạo ảnh sau khi xóa audit đang bị trống.');
  }

  const baseUrl = normalizeLatentMoeBaseUrl(params.endpointBaseUrl);
  const trimmedKey = params.latentApiKey.trim();
  const idempotencyKey = createIdempotencyKey();
  const directBody = buildDirectLatentGenerateBody(params, sanitizedPrompt);

  // Ưu tiên gọi trực tiếp từ trình duyệt (Latent.moe hỗ trợ CORS Access-Control-Allow-Origin: * cho /api/generate*)
  // để tránh IP máy chủ cloud (Netlify / Render / Cloudflare Workers) bị Cloudflare 403 Managed Challenge.
  let directChallengeError: string | null = null;
  try {
    const directRes = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify(directBody),
    });

    const directResult = await readUpstreamResponseSafely(directRes);
    if (directResult.ok && directResult.parsed && !directResult.isHtml) {
      return directResult.parsed as LatentMoeJob;
    }
    if (!directResult.isHtml && directResult.parsed) {
      const detail =
        directResult.parsed?.message ||
        directResult.parsed?.error ||
        `HTTP ${directResult.status}`;
      throw new Error(`Lỗi từ Latent.moe (${directResult.status}): ${detail}`);
    }
    if (directResult.isCloudflareChallenge) {
      directChallengeError = `Trình duyệt nhận phản hồi kiểm tra Cloudflare (HTTP ${directResult.status}) từ ${baseUrl}.`;
    } else if (directResult.isHtml) {
      directChallengeError = `Máy chủ ${baseUrl} trả về trang HTML (HTTP ${directResult.status}) thay vì JSON.`;
    }
  } catch (directErr: any) {
    // Nếu lỗi là lỗi API rõ ràng từ Latent.moe (400/401/429...) thì ném ra luôn, không lặp lại qua proxy
    if (directErr instanceof Error && directErr.message.startsWith('Lỗi từ Latent.moe (')) {
      throw directErr;
    }
    // Lỗi mạng/CORS hoặc Cloudflare HTML -> rơi xuống fallback proxy server
  }

  const endpoint = resolveLatentMoeApiEndpoint('generate');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      prompt: sanitizedPrompt,
      endpointBaseUrl: baseUrl,
      idempotencyKey,
    }),
  });

  const data = await parseJsonResponseSafely<{
    success?: boolean;
    job?: LatentMoeJob;
    error?: string;
  }>(response, endpoint);

  if (!response.ok || !data.success || !data.job) {
    throw new Error(
      data.error ||
        directChallengeError ||
        `Lỗi gửi lệnh tạo ảnh tới Latent.moe (${response.status})`
    );
  }
  return data.job as LatentMoeJob;
}

export async function pollLatentMoeJob(
  jobId: string,
  latentApiKey: string,
  endpointBaseUrl = DEFAULT_LATENT_BASE_URL
): Promise<LatentMoeJob> {
  const baseUrl = normalizeLatentMoeBaseUrl(endpointBaseUrl);
  const trimmedKey = latentApiKey.trim();

  try {
    const directRes = await fetch(`${baseUrl}/api/generate/${encodeURIComponent(jobId)}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
      },
    });

    const directResult = await readUpstreamResponseSafely(directRes);
    if (directResult.ok && directResult.parsed && !directResult.isHtml) {
      return directResult.parsed as LatentMoeJob;
    }
    if (!directResult.isHtml && directResult.parsed) {
      const detail =
        directResult.parsed?.message ||
        directResult.parsed?.error ||
        `HTTP ${directResult.status}`;
      throw new Error(`Lỗi kiểm tra tiến trình Latent.moe (${directResult.status}): ${detail}`);
    }
  } catch (directErr: any) {
    if (directErr instanceof Error && directErr.message.startsWith('Lỗi kiểm tra tiến trình Latent.moe (')) {
      throw directErr;
    }
  }

  const endpoint = `${resolveLatentMoeApiEndpoint(`status/${encodeURIComponent(jobId)}`)}?baseUrl=${encodeURIComponent(
    baseUrl
  )}`;
  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      'x-latent-api-key': trimmedKey,
    },
  });
  const data = await parseJsonResponseSafely<LatentMoeJob & { error?: string }>(
    response,
    endpoint
  );
  if (!response.ok) {
    throw new Error(data.error || `Lỗi kiểm tra tiến trình (${response.status})`);
  }
  return data as LatentMoeJob;
}

export async function checkLatentMoeCapacity(
  latentApiKey: string,
  endpointBaseUrl = DEFAULT_LATENT_BASE_URL
): Promise<{ workersOnline: number; queued: number }> {
  const baseUrl = normalizeLatentMoeBaseUrl(endpointBaseUrl);
  const trimmedKey = latentApiKey.trim();

  try {
    const directRes = await fetch(`${baseUrl}/api/generate/status`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
      },
    });

    const directResult = await readUpstreamResponseSafely(directRes);
    if (directResult.ok && directResult.parsed && !directResult.isHtml) {
      return directResult.parsed as { workersOnline: number; queued: number };
    }
    if (!directResult.isHtml && directResult.parsed) {
      const detail =
        directResult.parsed?.message ||
        directResult.parsed?.error ||
        `HTTP ${directResult.status}`;
      throw new Error(`Lỗi kiểm tra worker Latent.moe (${directResult.status}): ${detail}`);
    }
  } catch (directErr: any) {
    if (directErr instanceof Error && directErr.message.startsWith('Lỗi kiểm tra worker Latent.moe (')) {
      throw directErr;
    }
  }

  const endpoint = `${resolveLatentMoeApiEndpoint('capacity')}?baseUrl=${encodeURIComponent(
    baseUrl
  )}`;
  const response = await fetch(endpoint, {
    method: 'GET',
    headers: {
      'x-latent-api-key': trimmedKey,
    },
  });
  const data = await parseJsonResponseSafely<{ workersOnline: number; queued: number; error?: string }>(
    response,
    endpoint
  );
  if (!response.ok) {
    throw new Error(data.error || `Lỗi kiểm tra worker (${response.status})`);
  }
  return data;
}
