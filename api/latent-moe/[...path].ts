import {
  handleLatentMoeGenerateCore,
  handleLatentMoeStatusCore,
  handleLatentMoeCapacityCore,
  handleLatentMoeMediaCore,
} from "../../services/backend/latentMoeCore.js";

export interface VercelApiRequest {
  method?: string;
  body?: any;
  query?: Record<string, string | string[] | undefined>;
  headers?: Record<string, string | string[] | undefined>;
}

export interface VercelApiResponse {
  status: (statusCode: number) => VercelApiResponse;
  json: (data: any) => void;
  send: (body: any) => void;
  setHeader: (name: string, value: string) => void;
}

function getHeader(req: VercelApiRequest, key: string): string {
  const val = req.headers?.[key];
  return Array.isArray(val) ? val[0] || "" : val || "";
}

function getQueryString(req: VercelApiRequest, key: string): string {
  const val = req.query?.[key];
  return Array.isArray(val) ? val[0] || "" : val || "";
}

function extractApiKey(req: VercelApiRequest): string {
  const fromHeader = getHeader(req, "x-latent-api-key");
  if (fromHeader.trim()) return fromHeader.trim();
  const auth = getHeader(req, "authorization");
  if (/^Bearer\s+/i.test(auth)) return auth.replace(/^Bearer\s+/i, "").trim();
  return getQueryString(req, "key").trim();
}

export default async function handler(req: VercelApiRequest, res: VercelApiResponse) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-latent-api-key, Idempotency-Key");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");

  if (req.method === "OPTIONS") {
    return res.status(204).send("");
  }

  const rawPath = req.query?.path;
  const segments = Array.isArray(rawPath)
    ? rawPath
    : typeof rawPath === "string" && rawPath
      ? rawPath.split("/")
      : [];
  const action = segments[0] || "";

  if (req.method === "POST" && action === "generate") {
    const result = await handleLatentMoeGenerateCore(req.body || {});
    return res.status(result.status).json(result.body);
  }

  if (req.method === "GET" && action === "status" && segments[1]) {
    const result = await handleLatentMoeStatusCore(
      segments[1],
      extractApiKey(req),
      getQueryString(req, "baseUrl")
    );
    return res.status(result.status).json(result.body);
  }

  if (req.method === "GET" && action === "capacity") {
    const result = await handleLatentMoeCapacityCore(
      extractApiKey(req),
      getQueryString(req, "baseUrl")
    );
    return res.status(result.status).json(result.body);
  }

  if (req.method === "GET" && action === "media" && segments[1]) {
    const media = await handleLatentMoeMediaCore(
      segments[1],
      extractApiKey(req),
      getQueryString(req, "baseUrl")
    );
    if (media.status !== 200 || !media.data) {
      res.setHeader("Content-Type", media.contentType);
      return res.status(media.status).send(media.errorText || "Media proxy error");
    }
    res.setHeader("Content-Type", media.contentType);
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.status(200).send(Buffer.from(media.data));
  }

  return res.status(404).json({ success: false, error: `Unknown Latent.moe route: /${segments.join("/")}` });
}
