import {
  handleLatentMoeGenerateCore,
  handleLatentMoeStatusCore,
  handleLatentMoeCapacityCore,
  handleLatentMoeMediaCore,
} from "../../services/backend/latentMoeCore.js";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-latent-api-key, Idempotency-Key",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function jsonResponse(body: any, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function extractApiKey(req: Request, url: URL): string {
  const fromHeader = req.headers.get("x-latent-api-key");
  if (fromHeader && fromHeader.trim()) return fromHeader.trim();
  const auth = req.headers.get("authorization") || "";
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  return (url.searchParams.get("key") || "").trim();
}

export default async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(req.url);
  const subPath = url.pathname
    .replace(/^\/\.netlify\/functions\/latent-moe/, "")
    .replace(/^\/api\/latent-moe/, "")
    .replace(/^\/+/, "");

  const segments = subPath ? subPath.split("/").map((s) => decodeURIComponent(s)) : [];
  const action = segments[0] || "";

  if (req.method === "POST" && action === "generate") {
    try {
      const body = await req.json().catch(() => ({}));
      const result = await handleLatentMoeGenerateCore(body);
      return jsonResponse(result.body, result.status);
    } catch (err: any) {
      return jsonResponse(
        { success: false, error: err?.message || "Invalid JSON payload" },
        400
      );
    }
  }

  if (req.method === "GET" && action === "status" && segments[1]) {
    const apiKey = extractApiKey(req, url);
    const result = await handleLatentMoeStatusCore(
      segments[1],
      apiKey,
      url.searchParams.get("baseUrl")
    );
    return jsonResponse(result.body, result.status);
  }

  if (req.method === "GET" && action === "capacity") {
    const apiKey = extractApiKey(req, url);
    const result = await handleLatentMoeCapacityCore(apiKey, url.searchParams.get("baseUrl"));
    return jsonResponse(result.body, result.status);
  }

  if (req.method === "GET" && action === "media" && segments[1]) {
    const apiKey = extractApiKey(req, url);
    const media = await handleLatentMoeMediaCore(
      segments[1],
      apiKey,
      url.searchParams.get("baseUrl")
    );
    if (media.status !== 200 || !media.data) {
      return new Response(media.errorText || "Media proxy error", {
        status: media.status,
        headers: { ...CORS_HEADERS, "Content-Type": media.contentType },
      });
    }
    return new Response(media.data, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        "Content-Type": media.contentType,
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  return jsonResponse({ success: false, error: `Unknown Latent.moe route: /${subPath}` }, 404);
};
