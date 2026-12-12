interface CloudflarePagesEnv {
  GEMINI_API_KEY?: string;
  API_KEY?: string;
}

interface CloudflarePagesContext {
  request: Request;
  env?: CloudflarePagesEnv;
  params: {
    path?: string | string[];
  };
}

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, x-goog-api-key, x-goog-api-client",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
};

export async function onRequest(context: CloudflarePagesContext): Promise<Response> {
  const { request, env, params } = context;

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const rawSegments = Array.isArray(params?.path)
    ? params.path
    : typeof params?.path === "string" && params.path
      ? params.path.split("/")
      : url.pathname.replace(/^\/api\/gemini\/proxy\/?/, "").split("/");

  const cleanPath = "/" + rawSegments.filter(Boolean).join("/");

  let clientApiKey = request.headers.get("x-goog-api-key") || url.searchParams.get("key") || "";
  if (!clientApiKey) {
    const authHeader = request.headers.get("authorization") || "";
    if (/^Bearer\s+/i.test(authHeader)) {
      clientApiKey = authHeader.replace(/^Bearer\s+/i, "").trim();
    }
  }

  let activeApiKey = clientApiKey;
  if (!activeApiKey || activeApiKey === "system-proxy-key" || activeApiKey === "dummy-key") {
    activeApiKey = env?.GEMINI_API_KEY || env?.API_KEY || "";
  }

  if (!activeApiKey) {
    return new Response(
      JSON.stringify({
        error:
          "Yêu cầu cấu hình API Key: Vui lòng nhập Key Cá Nhân trên thiết lập hoặc cấu hình GEMINI_API_KEY trên Cloudflare Pages.",
      }),
      {
        status: 401,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
      }
    );
  }

  const searchParams = new URLSearchParams(url.search);
  searchParams.set("key", activeApiKey);
  const searchString = searchParams.toString() ? `?${searchParams.toString()}` : "";
  const targetUrl = `https://generativelanguage.googleapis.com${cleanPath}${searchString}`;

  const forwardHeaders = new Headers(request.headers);
  forwardHeaders.set("x-goog-api-key", activeApiKey);
  forwardHeaders.delete("host");

  try {
    const upstreamResponse = await fetch(targetUrl, {
      method: request.method,
      headers: forwardHeaders,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    });

    const responseHeaders = new Headers(upstreamResponse.headers);
    Object.entries(CORS_HEADERS).forEach(([k, v]) => responseHeaders.set(k, v));

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || "Lỗi kết nối Cloudflare Gemini Proxy." }),
      {
        status: 502,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json; charset=utf-8" },
      }
    );
  }
}
