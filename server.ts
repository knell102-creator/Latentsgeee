import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import https from "https";
import { URL } from "url";
import { handleGeminiProxyCore } from './services/backend/geminiCore.js';
import { generateCloudinarySignatureCore } from './services/backend/cloudinaryCore.js';
import { isFastLaneModel, handleFastLaneStreamProxy, handleFastLaneUnaryProxy } from './services/backend/toiuuduongtruyen.js';
import {
  handleLatentMoeGenerateCore,
  handleLatentMoeStatusCore,
  handleLatentMoeCapacityCore,
  handleLatentMoeMediaCore,
} from './services/backend/latentMoeCore.js';

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Cấu hình CORS để tránh lỗi Failed to fetch từ trình duyệt
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, x-goog-api-key, x-latent-api-key, idempotency-key, Authorization');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  app.use(express.json({
    limit: '50mb',
    verify: (req: any, _res, buf) => {
      req.rawBody = buf;
    }
  })); // Increased limit for larger payloads & preserve rawBody for Fast-Lane proxy
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // API routes
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() });
  });

  app.post("/api/gemini-proxy", async (req, res) => {
    const result = await handleGeminiProxyCore(req.body || {});
    res.status(result.status).json(result.body);
  });

  app.post("/api/generate-cloudinary-signature", async (req, res) => {
    const result = generateCloudinarySignatureCore(req.body?.paramsToSign || {});
    res.status(result.status).json(result.body);
  });

  app.post("/api/gemini/generate-image", async (req, res) => {
    const { prompt, model, aspectRatio, apiKey: clientApiKey } = req.body;
    
    let apiKey = clientApiKey;
    if (!apiKey || apiKey === "system-proxy-key" || apiKey === "dummy-key") {
      apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    }
    
    if (!apiKey) {
      return res.status(401).json({ error: "Server API Key not configured. Please set GEMINI_API_KEY in secrets." });
    }

    try {
      const ai = new GoogleGenAI({ 
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });
      
      const isImagen = model && model.includes('imagen');
      const modelsToTry = isImagen 
        ? [model, 'imagen-3.0-generate-002', 'imagen-3.0-fast-generate-001', 'imagen-3.0-generate-001', 'imagen-4.0-generate-001'] 
        : [model || 'gemini-2.5-flash-image', 'imagen-3.0-generate-002', 'imagen-3.0-fast-generate-001', 'imagen-3.0-generate-001', 'imagen-4.0-generate-001'];

      let lastError = null;

      for (const modelId of modelsToTry) {
        try {
          console.log(`Attempting image generation with model: ${modelId}`);
          const currentIsImagen = modelId.includes('imagen');
          
          if (currentIsImagen) {
            const result = await ai.models.generateImages({
              model: modelId,
              prompt: prompt,
              config: {
                numberOfImages: 1,
                aspectRatio: aspectRatio || '1:1',
              },
            });
            
            const imagePart = result.generatedImages?.[0]?.image;
            if (imagePart?.imageBytes) {
               return res.json({ 
                 imageData: `data:image/png;base64,${imagePart.imageBytes}`,
                 modelUsed: modelId
               });
            }
          } else {
            const result = await ai.models.generateContent({
              model: modelId,
              contents: [{ role: 'user', parts: [{ text: prompt }] }],
              config: {
                imageConfig: {
                  aspectRatio: aspectRatio || '1:1',
                }
              }
            });
            
            const contentPart = result.candidates?.[0]?.content?.parts;
            const imageFound = contentPart?.find(p => p.inlineData);
            
            if (imageFound?.inlineData) {
              const mimeType = imageFound.inlineData.mimeType || 'image/png';
              return res.json({ 
                imageData: `data:${mimeType};base64,${imageFound.inlineData.data}`,
                modelUsed: modelId
              });
            }
          }
        } catch (err: any) {
          console.warn(`Model ${modelId} failed:`, err.message || err);
          lastError = err;
          // Continue to next model if it is not an authentication failure (401)
          if (err.status === 401) {
            break;
          }
          continue;
        }
      }
      
      // If we reach here, all tried models failed or no image was generated
      if (lastError && (lastError.status === 429 || lastError.message?.includes("Quota"))) {
         return res.status(429).json({ 
            error: "Tất cả các model tạo ảnh đều đã hết hạn mức. Vui lòng thử lại sau 1-5 phút.",
            details: lastError.message
         });
      }

      res.status(404).json({ error: "Không thể tạo được ảnh sau khi thử nhiều model." });
    } catch (error: any) {
      console.error("Server-side image gen failed:", error);
      
      // Handle Quota Exceeded (429) specifically
      if (error.status === 429 || (error.message && error.message.includes("429")) || (error.message && error.message.includes("Quota exceeded"))) {
        return res.status(429).json({ 
          error: "Hết hạn mức (Quota exceeded) cho tạo ảnh AI. Vui lòng thử lại sau khoảng 1 phút hoặc kiểm tra cấu hình API Key của bạn.",
          retryAfter: 60
        });
      }

      res.status(500).json({ error: error.message || "Internal Server Error during image generation" });
    }
  });

  // Latent.moe Official API Proxy Routes (https://latent.moe/openapi.json)
  app.post("/api/latent-moe/generate", async (req, res) => {
    const result = await handleLatentMoeGenerateCore(req.body || {});
    return res.status(result.status).json(result.body);
  });

  app.get("/api/latent-moe/status/:id", async (req, res) => {
    const jobId = req.params.id;
    const latentApiKey =
      (req.headers["x-latent-api-key"] as string) ||
      (req.headers.authorization?.replace(/^Bearer\s+/i, "") || "");
    const result = await handleLatentMoeStatusCore(jobId, latentApiKey, req.query.baseUrl);
    return res.status(result.status).json(result.body);
  });

  app.get("/api/latent-moe/capacity", async (req, res) => {
    const latentApiKey =
      (req.headers["x-latent-api-key"] as string) ||
      (req.headers.authorization?.replace(/^Bearer\s+/i, "") || "");
    const result = await handleLatentMoeCapacityCore(latentApiKey, req.query.baseUrl);
    return res.status(result.status).json(result.body);
  });

  app.get("/api/latent-moe/media/:artworkId", async (req, res) => {
    const artworkId = req.params.artworkId;
    const latentApiKey =
      (req.query.key as string) || (req.headers["x-latent-api-key"] as string) || "";
    const media = await handleLatentMoeMediaCore(artworkId, latentApiKey, req.query.baseUrl);
    if (media.status !== 200 || !media.data) {
      res.setHeader("Content-Type", media.contentType);
      return res.status(media.status).send(media.errorText || `Failed to load media (${media.status})`);
    }
    res.setHeader("Content-Type", media.contentType);
    res.setHeader("Cache-Control", "public, max-age=3600");
    return res.send(Buffer.from(media.data));
  });

  app.post("/api/gemini/generate-content", async (req, res) => {
    const { prompt, model, systemInstruction, config, apiKey: clientApiKey } = req.body;
    
    let apiKey = clientApiKey;
    if (!apiKey || apiKey === "system-proxy-key" || apiKey === "dummy-key") {
      apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    }

    if (!apiKey) {
      return res.status(401).json({ error: "Server API Key not configured." });
    }

    try {
      const ai = new GoogleGenAI({ 
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const result = await ai.models.generateContent({
        model: model || 'gemini-flash-latest',
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          systemInstruction,
          ...config
        }
      });

      res.json({ text: result.text });
    } catch (error: any) {
      console.error("Server-side text gen failed:", error);
      res.status(500).json({ error: error.message || "Internal Server Error during text generation" });
    }
  });

  // API endpoint to analyze presets using Gemini AI
  app.post("/api/analyze-preset", async (req, res) => {
    const { content, model, apiKey: clientApiKey } = req.body;
    
    let apiKey = clientApiKey;
    if (!apiKey || apiKey === "system-proxy-key" || apiKey === "dummy-key") {
      apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    }

    if (!apiKey) {
      return res.status(401).json({ error: "Chưa cấu hình API Key trên Server. Vui lòng thiết lập GEMINI_API_KEY." });
    }

    if (!content) {
      return res.status(400).json({ error: "Nội dung preset không được để trống." });
    }

    try {
      const { analyzePresetWithAI } = await import("./services/presetAnalysisService.js");
      const sections = await analyzePresetWithAI(apiKey, content, model);
      res.json(sections);
    } catch (error: any) {
      console.error("Error analyzing preset:", error);
      res.status(500).json({ error: error.message || "Lỗi bất ngờ xảy ra khi phân tích preset." });
    }
  });

  // Generic Proxy for Gemini SDK (alternative to direct API endpoints)
  app.all("/api/gemini/proxy/*", async (req, res) => {
    let clientApiKey = req.headers["x-goog-api-key"] as string || req.query.key as string;
    
    if (!clientApiKey && req.headers.authorization) {
        const authHeader = req.headers.authorization;
        if (authHeader.startsWith("Bearer ")) {
            clientApiKey = authHeader.substring(7);
        }
    }

    let apiKey = clientApiKey;
    if (!apiKey || apiKey === "system-proxy-key" || apiKey === "dummy-key") {
      apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    }

    if (!apiKey) {
      console.warn("[PROXY] API Key missing in environment");
      return res.status(401).json({ error: "Server API Key not configured. Please set GEMINI_API_KEY in secrets." });
    }

    const apiPath = req.params[0] || "";
    let targetUrl = `https://generativelanguage.googleapis.com/${apiPath}`;
    
    // Xử lý query params
    const urlObj = new URL(targetUrl);
    if (req.url.includes('?')) {
      const queryStr = req.url.substring(req.url.indexOf('?') + 1);
      const searchParams = new URLSearchParams(queryStr);
      searchParams.set('key', apiKey);
      urlObj.search = searchParams.toString();
    } else {
      urlObj.searchParams.set('key', apiKey);
    }

    console.log(`[PROXY] ${req.method} ${apiPath}`);

    // 1. Ưu tiên xử lý trực tiếp bằng Native Node.js SDK (@google/genai) trên Server
    const modelMatch = apiPath.match(/models\/([^:]+)/);
    const modelName = modelMatch ? modelMatch[1] : "gemini-flash-latest";
    let parsedBody: any = req.body;
    if (typeof parsedBody === 'string') {
      try { parsedBody = JSON.parse(parsedBody); } catch (_) {}
    }
    parsedBody = parsedBody || {};
    const rawBody: Buffer | undefined = (req as any).rawBody;

    // Ưu tiên Fast-Lane Pass-Through cho đúng 5 model chỉ định
    if (isFastLaneModel(modelName)) {
      if (apiPath.includes(':streamGenerateContent')) {
        return await handleFastLaneStreamProxy({
          req,
          res,
          apiPath,
          apiKey,
          modelName,
          rawBody,
          parsedBody,
        });
      }
      if (apiPath.includes(':generateContent')) {
        return await handleFastLaneUnaryProxy({
          req,
          res,
          apiPath,
          apiKey,
          modelName,
          rawBody,
          parsedBody,
        });
      }
    }

    const nativeAi = new GoogleGenAI({ apiKey });
    const extractHttpStatus = (err: any): number => {
      const directStatus = Number(err?.status || err?.statusCode || err?.code || err?.error?.code);
      if (directStatus >= 400 && directStatus < 600) return directStatus;
      const msg = typeof err?.message === 'string' ? err.message : '';
      const codeMatch = msg.match(/"code"\s*:\s*(\d{3})/) || msg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
      if (codeMatch && codeMatch[1]) {
        const parsed = Number(codeMatch[1]);
        if (parsed >= 400 && parsed < 600) return parsed;
      }
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Too Many Requests')) return 429;
      if (msg.includes('API_KEY_INVALID') || msg.includes('INVALID_ARGUMENT')) return 400;
      if (msg.includes('NOT_FOUND')) return 404;
      return 500;
    };

    const parseUpstreamErrorPayload = (rawMsg: string, fallbackMsg: string): any => {
      const trimmed = typeof rawMsg === 'string' ? rawMsg.trim() : '';
      if (trimmed.startsWith('{')) {
        try {
          return JSON.parse(trimmed);
        } catch {
          // Keep raw string if not valid JSON
        }
      }
      return { error: trimmed || fallbackMsg };
    };

    const proxyConfig: any = {
      systemInstruction: parsedBody.systemInstruction,
      ...(parsedBody.generationConfig || {}),
      tools: parsedBody.tools
    };
    if (parsedBody.safetySettings) proxyConfig.safetySettings = parsedBody.safetySettings;
    if (parsedBody.toolConfig) proxyConfig.toolConfig = parsedBody.toolConfig;
    if (parsedBody.thinkingConfig && !proxyConfig.thinkingConfig) proxyConfig.thinkingConfig = parsedBody.thinkingConfig;

    // A. Xử lý Server-Side Streaming (streamGenerateContent)
    if (apiPath.includes(':streamGenerateContent')) {
      try {
        const streamResult = await nativeAi.models.generateContentStream({
          model: modelName,
          contents: parsedBody.contents || (parsedBody.prompt ? [{ role: 'user', parts: [{ text: parsedBody.prompt }] }] : []),
          config: proxyConfig
        });

        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');

        for await (const chunk of streamResult) {
          res.write(`data: ${JSON.stringify(chunk)}\n\n`);
        }
        res.end();
        return;
      } catch (streamError: any) {
        const errStatus = extractHttpStatus(streamError);
        const errMsg = streamError?.message || String(streamError || "Lỗi tạo nội dung trên server.");
        if (errStatus === 429) {
          console.info(`[SERVER Gemini Stream Passthrough (429) - ${modelName}]: Chuyển tiếp lỗi giới hạn quota về client để xoay tua key/model.`);
        } else if (errStatus >= 400 && errStatus < 500) {
          console.warn(`[SERVER Gemini Stream Warning (${errStatus})]:`, errMsg);
        } else {
          console.error("[SERVER Gemini Stream Error]:", errMsg);
        }

        // Không gọi lặp lại generateContent với lỗi 429/400/401/403/404 hoặc khi header đã gửi để tránh nhân đôi lỗi quota
        const shouldSkipNonStreamFallback =
          res.headersSent ||
          [400, 401, 403, 404, 429].includes(errStatus);

        if (shouldSkipNonStreamFallback) {
          if (!res.headersSent) {
            return res.status(errStatus).json(parseUpstreamErrorPayload(errMsg, "Lỗi tạo nội dung trên server."));
          }
          res.end();
          return;
        }

        // Chỉ fallback sang generateContent nếu lỗi là do stream không được hỗ trợ
        try {
          const singleRes = await nativeAi.models.generateContent({
            model: modelName,
            contents: parsedBody.contents || (parsedBody.prompt ? [{ role: 'user', parts: [{ text: parsedBody.prompt }] }] : []),
            config: proxyConfig
          });
          res.status(200);
          res.setHeader('Content-Type', 'text/event-stream');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          res.write(`data: ${JSON.stringify(singleRes)}\n\n`);
          res.end();
          return;
        } catch (fallbackErr: any) {
          const fallbackStatus = extractHttpStatus(fallbackErr);
          if (!res.headersSent) {
            return res.status(fallbackStatus).json(parseUpstreamErrorPayload(fallbackErr?.message, "Lỗi tạo nội dung trên server."));
          }
          res.end();
          return;
        }
      }
    }

    // B. Xử lý Server-Side GenerateContent đơn lẻ
    if (apiPath.includes(':generateContent')) {
      try {
        const generateRes = await nativeAi.models.generateContent({
          model: modelName,
          contents: parsedBody.contents || (parsedBody.prompt ? [{ role: 'user', parts: [{ text: parsedBody.prompt }] }] : []),
          config: proxyConfig
        });
        return res.status(200).json(generateRes);
      } catch (generateErr: any) {
        const errStatus = extractHttpStatus(generateErr);
        const errMsg = generateErr?.message || String(generateErr || "Lỗi xử lý Gemini generateContent trên server.");
        if (errStatus === 429) {
          console.info(`[SERVER Gemini Generate Passthrough (429) - ${modelName}]: Chuyển tiếp lỗi giới hạn quota về client để xoay tua key/model.`);
        } else if (errStatus >= 400 && errStatus < 500) {
          console.warn(`[SERVER Gemini Generate Warning (${errStatus})]:`, errMsg);
        } else {
          console.error("[SERVER Gemini Generate Error]:", errMsg);
        }
        return res.status(errStatus).json(parseUpstreamErrorPayload(errMsg, "Lỗi xử lý Gemini generateContent trên server."));
      }
    }

    // C. Xử lý Server-Side EmbedContent / BatchEmbedContents
    if (apiPath.includes(':embedContent') || apiPath.includes(':batchEmbedContents')) {
      try {
        let contentsToEmbed: any[] = [];
        if (parsedBody.requests && Array.isArray(parsedBody.requests)) {
          contentsToEmbed = parsedBody.requests.map((r: any) => r.content || { parts: [{ text: '' }] });
        } else if (parsedBody.contents) {
          contentsToEmbed = Array.isArray(parsedBody.contents) ? parsedBody.contents : [parsedBody.contents];
        } else if (parsedBody.content) {
          contentsToEmbed = [parsedBody.content];
        }

        const normalizedEmbedModel = modelName.startsWith('models/') ? modelName : `models/${modelName}`;
        const EMBED_BATCH_LIMIT = 100;
        if (contentsToEmbed.length <= EMBED_BATCH_LIMIT) {
          const embedRes = await nativeAi.models.embedContent({
            model: normalizedEmbedModel,
            contents: contentsToEmbed
          });
          return res.status(200).json(embedRes);
        }

        const mergedEmbeddings: any[] = [];
        let lastMetadata: any = undefined;
        for (let i = 0; i < contentsToEmbed.length; i += EMBED_BATCH_LIMIT) {
          const batch = contentsToEmbed.slice(i, i + EMBED_BATCH_LIMIT);
          const batchRes = await nativeAi.models.embedContent({
            model: normalizedEmbedModel,
            contents: batch
          });
          if (Array.isArray(batchRes?.embeddings)) {
            mergedEmbeddings.push(...batchRes.embeddings);
          }
          if (batchRes?.metadata) {
            lastMetadata = batchRes.metadata;
          }
        }
        return res.status(200).json({
          embeddings: mergedEmbeddings,
          ...(lastMetadata ? { metadata: lastMetadata } : {})
        });
      } catch (embedErr: any) {
        const errStatus = extractHttpStatus(embedErr);
        const errMsg = embedErr?.message || String(embedErr || "Lỗi tạo vector embedding trên server.");
        if (errStatus === 429) {
          console.info(`[SERVER Gemini Embed Passthrough (429) - ${modelName}]: Chuyển tiếp lỗi giới hạn quota về client.`);
        } else if (errStatus >= 400 && errStatus < 500) {
          console.warn(`[SERVER Gemini Embed Warning (${errStatus})]:`, errMsg);
        } else {
          console.error("[SERVER Gemini Embed Error]:", errMsg);
        }
        return res.status(errStatus).json(parseUpstreamErrorPayload(errMsg, "Lỗi tạo vector embedding trên server."));
      }
    }

    // D. Đối với các endpoint khác (ví dụ lấy danh sách model hoặc OpenAI compat v1beta/openai/chat/completions): dùng fetch an toàn
    const streamStartTime = Date.now();
    const isOpenAiCompatPath = apiPath.toLowerCase().includes('openai/');
    const modelFromBody = typeof parsedBody?.model === 'string' && parsedBody.model ? parsedBody.model : modelName;
    const upstreamAbortController = new AbortController();
    let clientDisconnected = false;
    let upstreamTimedOut = false;

    const onProxyClientClose = () => {
      if (!res.writableEnded) {
        clientDisconnected = true;
        upstreamAbortController.abort(new Error('Client disconnected'));
      }
    };
    res.on('close', onProxyClientClose);

    // Đặt timeout chủ động ở 295s để kịp đẩy SSE error event trước khi Node đóng socket
    const upstreamTimeoutTimer = setTimeout(() => {
      upstreamTimedOut = true;
      upstreamAbortController.abort(new Error('Upstream stream timed out after 295s'));
    }, 295000);

    try {
      const requestHeaders = new Headers();
      const blockedBrowserHeaders = new Set([
        'host',
        'content-length',
        'connection',
        'accept-encoding',
        'cookie',
        'origin',
        'referer',
        'user-agent',
      ]);
      Object.entries(req.headers).forEach(([key, value]) => {
        const lowerKey = key.toLowerCase();
        if (
          typeof value === 'string' &&
          !blockedBrowserHeaders.has(lowerKey) &&
          !lowerKey.startsWith('sec-')
        ) {
          requestHeaders.set(key, value);
        }
      });
      requestHeaders.set("x-goog-api-key", apiKey);
      if (isOpenAiCompatPath) {
        requestHeaders.set("Authorization", `Bearer ${apiKey}`);
        if (!requestHeaders.has("content-type")) {
          requestHeaders.set("Content-Type", "application/json");
        }
      }
      requestHeaders.set("accept-encoding", "identity");

      const fetchOptions: RequestInit = {
        method: req.method,
        headers: requestHeaders,
        signal: upstreamAbortController.signal,
        // @ts-ignore
        duplex: 'half'
      };

      if (req.method !== 'GET' && req.method !== 'HEAD' && req.body) {
        fetchOptions.body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
      }

      const upstreamTargetUrl = isOpenAiCompatPath
        ? `https://generativelanguage.googleapis.com/${apiPath}`
        : urlObj.toString();

      let response = await fetch(upstreamTargetUrl, fetchOptions);
      res.status(response.status);
      response.headers.forEach((value, name) => {
        const lowerName = name.toLowerCase();
        if (!['content-encoding', 'transfer-encoding', 'connection', 'content-length'].includes(lowerName)) {
          res.setHeader(name, value);
        }
      });
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Cache-Control', 'no-cache, no-transform, no-store, must-revalidate');
      res.setHeader('Connection', 'keep-alive');
      if (typeof (res as any).flushHeaders === 'function') {
        (res as any).flushHeaders();
      }

      const responseContentType = (response.headers.get('content-type') || '').toLowerCase();
      const shouldEmitSseError = isOpenAiCompatPath || responseContentType.includes('text/event-stream');
      let totalStreamBytes = 0;
      let streamErrorEmitted = false;

      const emitProxySseStreamError = (streamErr: any) => {
        const elapsedSec = ((Date.now() - streamStartTime) / 1000).toFixed(1);
        const errMsg = upstreamTimedOut
          ? `Upstream stream timed out (${elapsedSec}s)`
          : (streamErr?.message || 'Upstream stream interrupted');
        console.error(`[PROXY] Streaming error (${modelFromBody}, ${elapsedSec}s):`, errMsg);

        if (shouldEmitSseError && res.headersSent && !res.writableEnded && !clientDisconnected) {
          streamErrorEmitted = true;
          const sseErrorPayload = {
            error: {
              code: 504,
              message: `Upstream stream interrupted or timed out (${modelFromBody}, ${elapsedSec}s): ${errMsg}`,
              status: "DEADLINE_EXCEEDED",
            },
          };
          res.write(`data: ${JSON.stringify(sseErrorPayload)}\n\n`);
        }
      };

      if (response.body) {
        if (typeof (response.body as any).getReader === 'function') {
          // @ts-ignore
          const reader = response.body.getReader();
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value && (value as Uint8Array).length) {
                totalStreamBytes += (value as Uint8Array).length;
              }
              if (!res.writableEnded && !clientDisconnected) {
                res.write(value);
              }
            }
          } catch (streamErr: any) {
            emitProxySseStreamError(streamErr);
          } finally {
            try {
              reader.releaseLock();
            } catch (_) {}
          }
        } else {
          try {
            for await (const chunk of (response.body as any)) {
              if (chunk && typeof chunk.length === 'number') {
                totalStreamBytes += chunk.length;
              }
              if (!res.writableEnded && !clientDisconnected) {
                res.write(chunk);
              }
            }
          } catch (streamErr: any) {
            emitProxySseStreamError(streamErr);
          }
        }
      }

      if (
        response.ok &&
        shouldEmitSseError &&
        totalStreamBytes === 0 &&
        !streamErrorEmitted &&
        res.headersSent &&
        !res.writableEnded &&
        !clientDisconnected
      ) {
        const elapsedSec = ((Date.now() - streamStartTime) / 1000).toFixed(1);
        console.warn(`[PROXY] Upstream /v1 trả về luồng 0 byte (${modelFromBody}, ${elapsedSec}s)`);
        const zeroBytePayload = {
          error: {
            code: 502,
            message: `Upstream /v1 trả về luồng 0 byte (${modelFromBody}, ${elapsedSec}s).`,
            status: "UNAVAILABLE",
          },
        };
        res.write(`data: ${JSON.stringify(zeroBytePayload)}\n\n`);
      }

      if (!res.writableEnded) {
        res.end();
      }
      return;
    } catch (fetchErr: any) {
      const elapsedSec = ((Date.now() - streamStartTime) / 1000).toFixed(1);
      if (clientDisconnected) {
        if (!res.writableEnded) res.end();
        return;
      }
      console.error(`[PROXY] Other endpoint fetch error (${modelFromBody}, ${elapsedSec}s):`, fetchErr);
      if (!res.headersSent) {
        return res.status(upstreamTimedOut ? 504 : 500).json({
          error: upstreamTimedOut
            ? `Upstream stream timed out after ${elapsedSec}s (${modelFromBody})`
            : (fetchErr.message || "Lỗi proxy server."),
        });
      }
      if (!res.writableEnded) {
        res.end();
      }
      return;
    } finally {
      clearTimeout(upstreamTimeoutTimer);
      res.off('close', onProxyClientClose);
    }
  });

  // Chặn tuyệt đối các route /api/* bị rơi xuống SPA fallback trả về index.html
  app.all("/api/*", (req, res) => {
    return res.status(404).json({
      success: false,
      error: `API route not found: ${req.originalUrl}`,
    });
  });

  const isProductionRuntime =
    process.env.NODE_ENV === "production" ||
    Boolean(process.argv[1] && process.argv[1].endsWith("server.cjs"));

  // Vite middleware for development (khởi tạo song song để mở port ngay lập tức, tránh timeout khi cold start)
  if (!isProductionRuntime) {
    let viteInstance: Awaited<ReturnType<typeof createViteServer>> | null = null;
    const vitePromise = createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    })
      .then((v) => {
        viteInstance = v;
        return v;
      })
      .catch((err) => {
        console.error("Failed to initialize Vite dev middleware:", err);
        throw err;
      });

    app.use(async (req, res, next) => {
      try {
        const vite = viteInstance ?? (await vitePromise);
        return vite.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.requestTimeout = 360000;
}

startServer();
