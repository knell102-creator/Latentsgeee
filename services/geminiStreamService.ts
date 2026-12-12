import { GoogleGenAI } from "@google/genai";
import { getCurrentlyUsedApiKey, getApiSettings } from "./geminiService";
import { rotationIndices } from "./apiService";
import { DEFAULT_SAFETY_SETTINGS } from "../constants";
import { getModelChainForTask, TaskCategory, setLastSuccessfulModel, createFallbackKeyRotator, isInvalidKeyError, isRateLimitError } from "../utils/modelFallback";
import { getAiClient } from "./aiClient";
import { apiRunningService } from "./apiRunningService";
import { fallbackEventService } from "./fallbackEventService";
import { apiKeyManager } from "../utils/apiKeyManager";
import { fallbackPromptService } from "./fallbackPromptService";
import { parseApiError } from "../utils/apiErrorParser";
import { globalApiQueue } from "./ai/globalApiQueue";
import { PrefillPayloadBuilder } from "./ai/PrefillPayloadBuilder";
import { removeTuongThanTag } from "../utils/xmlSanitizerUtils";
import { applyThinkingConfig } from "../utils/thinkingLevelUtils";
import { advanceModelAndKeyOnError, buildFailedChainSummary } from "../utils/standardFallbackHelper";
import { isGoogleSearchSupported, sanitizeSearchConfig } from "../utils/searchGuard";
import {
  isNarrativeStructuredEligible,
  NARRATIVE_STRUCTURED_RESPONSE_SCHEMA,
  StructuredStreamXmlAdapter,
  finalizeStructuredNarrativeOutput,
} from "./ai/StructuredNarrativeHelper";
import { executeProtocolAwareStream, shouldUseOpenAiV1Transport } from "./ai/apiProtocolRouter";

export async function generateGameResponseStream(
  prompt: string,
  modelName: string,
  onChunk: (text: string) => void,
  signal?: AbortSignal,
  onModelUsed?: (model: string) => void,
  systemInstruction?: string,
  useGoogleSearch?: boolean,
  category: TaskCategory = 'main',
  onResetStream?: () => void,
  responseMimeType?: string,
  purpose: string = "Tạo lời kể truyện",
  enablePrefill: boolean = true,
  prefillModelText: string = PrefillPayloadBuilder.DEFAULT_PREFILL_TEXT,
  disableFallback: boolean = false
): Promise<string> {
  const callStartTime = Date.now();
  const settings = getApiSettings();
  let apiKey = '';
  let apiKeyLabel = '';
  
  if (settings.apiKeySource === 'system') {
      apiKeyLabel = 'Key Hệ Thống';
      apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || "system-proxy-key";
  } else if (settings.apiKeySource === 'proxy') {
      apiKeyLabel = 'Proxy API';
      apiKey = settings.proxyKey || 'dummy-key';
  } else {
      apiKey = getCurrentlyUsedApiKey() || '';
      if (!apiKey) {
        throw new Error("API key is missing.");
      }
      const keys = (settings.userApiKeys || []).filter(k => k && k.trim() !== '');
      const kIdx = keys.indexOf(apiKey);
      apiKeyLabel = kIdx !== -1 ? `API Key #${kIdx + 1}` : 'Key Cá Nhân';
  }

  const modelChain = disableFallback
    ? [modelName || settings.model || 'gemini-flash-latest']
    : getModelChainForTask(category, settings, modelName);
  const keyRotator = createFallbackKeyRotator(settings, apiKey);
  let lastError: any = null;

  for (let i = 0; i < modelChain.length; i++) {
    let currentModel = modelChain[i];

    // Lớp bảo vệ 1 (PRE-CHECK): Chặn các model đòi Interactions API ngay từ đầu
    const interactionsOnlyModels = [
      "deep-research-pro-preview-12-2025",
      "deep-research-max-preview-04-2026",
      "deep-research-preview-04-2026",
      "antigravity-preview-05-2026",
      "gemini-omni-flash-preview"
    ];

    if (interactionsOnlyModels.includes(currentModel)) {
        console.warn(`Model ${currentModel} yêu cầu Interactions API. Hệ thống hiện chưa hỗ trợ endpoint này, tự động fallback về gemini-3.5-flash.`);
        currentModel = "gemini-3.5-flash";
        modelChain[i] = currentModel;
    }

    const keyInfo = keyRotator.getCurrentKey();
    if (!keyInfo) {
        break;
    }
    const { apiKey: activeKey, apiKeyLabel: activeKeyLabel } = keyInfo;
    const isSearchModelSupported = isGoogleSearchSupported(currentModel);
    let disableSearchForCurrentModel = false;
    let shouldStopChainAfterModel = false;

    for (let searchAttempt = 0; searchAttempt < 2; searchAttempt++) {
      let currentTaskId: string = '';

      try {
        const ai = getAiClient(settings, activeKey);

        const config: any = {
            safetySettings: settings.safetySettings || DEFAULT_SAFETY_SETTINGS,
        };

        if (settings.temperature !== undefined) config.temperature = settings.temperature;
        if (settings.maxOutputTokens !== undefined) config.maxOutputTokens = settings.maxOutputTokens;
        if (settings.topK !== undefined) config.topK = settings.topK;
        if (settings.topP !== undefined) config.topP = settings.topP;
        
        if (systemInstruction) {
            config.systemInstruction = systemInstruction;
        }

        const updatedConfig = applyThinkingConfig(currentModel, config, settings);
        Object.keys(config).forEach(k => delete config[k]);
        Object.assign(config, updatedConfig);

        const useStructuredNarrative = isNarrativeStructuredEligible({
            modelName: currentModel,
            responseMimeType,
            prompt,
            systemInstruction,
            enableNarrativeStructured: category === 'main',
        });

        const enableGoogleSearch =
            !useStructuredNarrative &&
            !disableSearchForCurrentModel &&
            Boolean(useGoogleSearch) &&
            responseMimeType !== 'application/json' &&
            isSearchModelSupported;

        if (Boolean(useGoogleSearch) && !useStructuredNarrative && !disableSearchForCurrentModel && !isSearchModelSupported) {
            console.warn(`[SearchGuard] Model '${currentModel}' không hỗ trợ Google Search Grounding. Tự động tắt Grounding cơ học để chạy thuần văn bản.`);
        }

        if (useStructuredNarrative) {
            delete config.tools;
            delete config.toolConfig;
            config.responseMimeType = "application/json";
            config.responseSchema = NARRATIVE_STRUCTURED_RESPONSE_SCHEMA;
        } else {
            if (enableGoogleSearch) {
                config.tools = [{ googleSearch: {} }];
            } else {
                delete config.tools;
                delete config.toolConfig;
            }

            if (responseMimeType) {
                config.responseMimeType = responseMimeType;
            }
        }

        const finalConfig = sanitizeSearchConfig(currentModel, config);
        
        // Xây dựng contents sử dụng PrefillPayloadBuilder (không chèn prefill role: "model" khi dùng nguồn Proxy hoặc /v1 OpenAI)
        const isProxy = settings.apiKeySource === 'proxy';
        const protocolRoute = shouldUseOpenAiV1Transport(currentModel, settings, category, activeKey);
        const shouldUsePrefill = !isProxy && !protocolRoute.useV1 && !useStructuredNarrative && !!settings.useAiOath && enablePrefill && !PrefillPayloadBuilder.isNoPrefillTargetModel(currentModel) && PrefillPayloadBuilder.isPrefillEligible(currentModel, responseMimeType, isProxy);
        const finalPrefillText = prefillModelText;
        const contents = PrefillPayloadBuilder.buildContents({
            prompt,
            enablePrefill: shouldUsePrefill,
            enableUserAnchor: !useStructuredNarrative && !!settings.useAiOath && enablePrefill,
            enableFewShotMultiTurn: useStructuredNarrative,
            modelName: currentModel,
            responseMimeType,
            prefillModelText: finalPrefillText,
            isProxy: isProxy || protocolRoute.useV1
        });

        const elapsedSeconds = ((Date.now() - callStartTime) / 1000).toFixed(1);
        console.log(`[API CALL INFO] Nguồn: ${settings.apiKeySource} | ${activeKeyLabel} : ${currentModel} : ${elapsedSeconds}s : ${purpose}${useStructuredNarrative ? ' [Structured+FewShot]' : ''}${useGoogleSearch ? ` (Search: ${enableGoogleSearch})` : ''} : services/geminiStreamService.ts`);

        const requestPayloadStr = JSON.stringify(contents, null, 2);
        currentTaskId = apiRunningService.start(currentModel, activeKeyLabel, purpose, requestPayloadStr);

        const responseStreamPromise = globalApiQueue.enqueue(async () => {
          return await executeProtocolAwareStream({
            ai,
            modelName: currentModel,
            contents,
            config: finalConfig,
            settings,
            category,
            apiKeyOverride: activeKey,
            signal,
            purpose,
            callerFile: 'services/geminiStreamService.ts',
          });
        }, 0); // Priority 0 - Cao nhất cho tương tác cốt truyện chính

      // Use apiTimeout from settings or default to 60s
      const apiTimeout = (getApiSettings().apiTimeout || 60) * 1000;
      const timeoutPromise = new Promise<never>((_, reject) => 
        setTimeout(() => reject(new Error(`Timeout: Không nhận được phản hồi từ AI sau ${getApiSettings().apiTimeout || 60}s. Vui lòng thử lại hoặc đổi Model.`)), apiTimeout)
      );

      const responseStream = await Promise.race([responseStreamPromise, timeoutPromise]);

      return await new Promise((resolve, reject) => {
        let isSettled = false;
        let streamTimeoutId: NodeJS.Timeout | null = null;
        let contentTimeoutId: NodeJS.Timeout | null = null;

        const clearStreamTimeout = () => {
          if (streamTimeoutId) {
            clearTimeout(streamTimeoutId);
            streamTimeoutId = null;
          }
        };

        const clearContentTimeout = () => {
          if (contentTimeoutId) {
            clearTimeout(contentTimeoutId);
            contentTimeoutId = null;
          }
        };

        const safeResolve = (value: string) => {
          if (isSettled) return;
          isSettled = true;
          clearStreamTimeout();
          clearContentTimeout();
          if (signal) {
            signal.removeEventListener('abort', onAbort);
          }
          resolve(value);
        };

        const safeReject = (reason: any) => {
          if (isSettled) return;
          isSettled = true;
          clearStreamTimeout();
          clearContentTimeout();
          if (signal) {
            signal.removeEventListener('abort', onAbort);
          }
          reject(reason);
        };

        const resetStreamTimeout = (isFirstChunk = false) => {
          if (streamTimeoutId) clearTimeout(streamTimeoutId);
          // Cho phép thời gian chờ chunk đầu tiên dài hơn (45s hoặc apiTimeout) để hỗ trợ các model có thinking budget
          const timeoutMs = isFirstChunk ? Math.max(45000, apiTimeout) : 25000;
          streamTimeoutId = setTimeout(() => {
            console.warn(`[Stream Timeout] No chunk received for ${timeoutMs / 1000}s. Aborting stream of ${currentModel}...`);
            safeReject(new Error(`Timeout: Luồng stream từ AI bị treo quá ${timeoutMs / 1000}s không có dữ liệu mới.`));
          }, timeoutMs);
        };

        const startContentTimeout = () => {
          if (contentTimeoutId) clearTimeout(contentTimeoutId);
          contentTimeoutId = setTimeout(() => {
            console.warn(`[Content Timeout] AI không xuất hiện văn bản cốt truyện (🖋️) sau ${getApiSettings().apiTimeout || 60}s. Aborting stream of ${currentModel}...`);
            safeReject(new Error(`Timeout: AI không xuất hiện văn bản cốt truyện (🖋️) sau ${getApiSettings().apiTimeout || 60}s (quá thời gian suy nghĩ). Tự động chuyển sang model tiếp theo.`));
          }, apiTimeout);
        };

        if (signal?.aborted) {
          apiRunningService.stop(currentTaskId);
          fallbackEventService.stop();
          return safeReject(new Error("AbortError"));
        }

        const onAbort = () => {
          apiRunningService.stop(currentTaskId);
          fallbackEventService.stop();
          safeReject(new Error("AbortError"));
        };

        if (signal) {
          signal.addEventListener('abort', onAbort);
        }

        resetStreamTimeout(true); // Start initial stream response timeout (long timeout for thinking phase)
        startContentTimeout(); // Bắt đầu đếm ngược thời gian chờ xuất hiện chữ/cốt truyện (🖋️)

        (async () => {
          let fullText = (shouldUsePrefill && finalPrefillText) ? finalPrefillText : "";
          let startedThinking = (shouldUsePrefill && finalPrefillText && (finalPrefillText.includes('<thinking>') || finalPrefillText.includes('<think>'))) ? true : false;
          let endedThinking = false;
          const deduplicationState = { buffer: '', hasStripped: false };
          const structuredAdapter = useStructuredNarrative ? new StructuredStreamXmlAdapter() : null;

          // Nếu có prefill, gửi trước chunk prefill đã làm sạch cho người nhận để đồng bộ UI
          if (shouldUsePrefill && finalPrefillText && onChunk) {
              const cleanPrefill = removeTuongThanTag(finalPrefillText);
              if (cleanPrefill) {
                  onChunk(cleanPrefill);
              }
          }

          try {
            let firstChunkReceived = false;
            try {
              for await (const chunk of responseStream) {
                if (signal?.aborted) {
                  throw new Error("AbortError");
                }
                if (isSettled) {
                  break;
                }
                resetStreamTimeout(false); // Reset timer on receiving each subsequent chunk

                if (!firstChunkReceived) {
                    firstChunkReceived = true;
                    if (onModelUsed) onModelUsed(currentModel);
                }

                let chunkThought = "";
                let chunkText = "";
                const parts = chunk.candidates?.[0]?.content?.parts || [];

                for (const p of parts as any[]) {
                    if (p.thought === true && p.text) {
                        chunkThought += p.text;
                    } else if (p.text) {
                        chunkText += p.text;
                    }
                }
                
                if (parts.length === 0) {
                    try {
                        const t = chunk.text;
                        if (t) {
                            chunkText = t;
                        }
                    } catch (e) {
                        // Safe ignore if text getter fails on empty/non-text chunks
                    }
                }

                if (structuredAdapter) {
                    if (chunkText) {
                        const xmlChunk = structuredAdapter.pushChunk(chunkText);
                        if (xmlChunk) {
                            fullText += xmlChunk;
                            clearContentTimeout();
                            onChunk(xmlChunk);
                        }
                    }
                } else {
                    let currentTextToSend = "";
                    if (chunkThought) {
                        if (!startedThinking) {
                            startedThinking = true;
                            currentTextToSend += "<thinking>\n";
                        }
                        currentTextToSend += removeTuongThanTag(chunkThought);
                    }

                    if (chunkText) {
                        // If we were receiving native thought, and now we receive text, close it!
                        if (startedThinking && !endedThinking) {
                            endedThinking = true;
                            currentTextToSend += "\n</thinking>\n\n";
                        }
                        let cleaned = removeTuongThanTag(chunkText);
                        if (shouldUsePrefill) {
                            cleaned = PrefillPayloadBuilder.processDeduplicationChunk(cleaned, deduplicationState);
                        }
                        currentTextToSend += cleaned;
                        // Đã nhận được văn bản cốt truyện thực tế (🖋️) -> Hủy bộ đếm timeout chờ xuất chữ
                        clearContentTimeout();
                    }

                    if (currentTextToSend) {
                        fullText += currentTextToSend;
                        onChunk(currentTextToSend);
                    }
                }
              }
            } catch (iterErr: any) {
              const iterMsg = iterErr?.message || String(iterErr || '');
              const isIncompleteSse =
                iterMsg.includes('Incomplete JSON segment at the end') ||
                iterMsg.includes('exception parsing stream chunk');
              if (!isIncompleteSse) {
                throw iterErr;
              }
              console.warn(`[geminiStreamService] Phát hiện lỗi cắt đoạn SSE (${iterMsg}). Đang phục hồi...`);
              if (!firstChunkReceived) {
                const singleRes = await ai.models.generateContent({
                  model: currentModel,
                  contents,
                  config: finalConfig
                });
                const rawSingleText = singleRes.text || '';
                if (structuredAdapter && rawSingleText) {
                  const xmlChunk = structuredAdapter.pushChunk(rawSingleText);
                  if (xmlChunk) {
                    fullText += xmlChunk;
                    clearContentTimeout();
                    onChunk(xmlChunk);
                  }
                } else {
                  const cleaned = removeTuongThanTag(rawSingleText);
                  if (cleaned) {
                    fullText += cleaned;
                    clearContentTimeout();
                    onChunk(cleaned);
                  }
                }
                if (onModelUsed) onModelUsed(currentModel);
              }
            }

            if (isSettled) return;

            if (structuredAdapter) {
                fullText = finalizeStructuredNarrativeOutput(
                    structuredAdapter.getRawJson(),
                    structuredAdapter.getXmlOutput()
                );
            } else if (startedThinking && !endedThinking) {
                endedThinking = true;
                const closure = "\n</thinking>\n\n";
                fullText += closure;
                onChunk(closure);
            }

            // Cơ chế cơ học loại bỏ thẻ <tuong_than>
            let finalText = removeTuongThanTag(fullText);

            if (!finalText || finalText.trim() === "") {
               throw new Error("Phản hồi từ AI rỗng sau khi làm sạch.");
            }

            // Success! Stop both UI elements
            apiRunningService.stop(currentTaskId, finalText);
            fallbackEventService.stop();
            if (category) {
              setLastSuccessfulModel(category, currentModel);
            }
            keyRotator.onSuccess(activeKey);

            safeResolve(finalText);
          } catch (error: any) {
            // Error occurred during streaming
            apiRunningService.stop(currentTaskId, `Lỗi: ${error?.message || error}`);
            safeReject(error);
          }
        })();
      });
      } catch (error: any) {
          // Stop the small toast for this failed attempt
          apiRunningService.stop(currentTaskId, `Lỗi: ${error?.message || error}`);
          console.warn(`[Stream Fallback] Model ${currentModel} (${activeKeyLabel}) failed:`, error.message || error);
          lastError = error;
          
          // If it's an AbortError, don't fallback, just throw
          if (error.message === "AbortError" || signal?.aborted) {
              fallbackEventService.stop();
              throw error;
          }

          const errMsgLower = (error?.message || String(error || '')).toLowerCase();
          const isApiKeyInvalidText =
              errMsgLower.includes('api_key_invalid') || errMsgLower.includes('api key not valid');
          const is400 = isInvalidKeyError(error);
          const is429 = isRateLimitError(error);

          // Nếu model có tiền tố gemini nhưng bị từ chối Grounding/Tool ở runtime (không phải lỗi API Key),
          // tự động tắt cơ học Grounding và thử lại thuần văn bản 1 lần trên chính model đó.
          if (
              searchAttempt === 0 &&
              Boolean(useGoogleSearch) &&
              !disableSearchForCurrentModel &&
              isSearchModelSupported &&
              !isApiKeyInvalidText &&
              (is400 ||
                  errMsgLower.includes('search') ||
                  errMsgLower.includes('grounding') ||
                  errMsgLower.includes('tool') ||
                  errMsgLower.includes('not supported') ||
                  errMsgLower.includes('unsupported'))
          ) {
              console.warn(`[SearchGuard] Model '${currentModel}' từ chối Google Search Grounding (${error?.message || error}). Tự động tắt Grounding cơ học và thử lại thuần văn bản...`);
              disableSearchForCurrentModel = true;
              if (onResetStream) {
                  onResetStream();
              }
              continue;
          }

          const { shouldStopChain } = await advanceModelAndKeyOnError({
              error,
              currentModel,
              nextModel: modelChain[i + 1],
              modelIndex: i,
              totalModels: modelChain.length,
              activeKey,
              keyRotator,
              is400,
              is429,
              signal,
              onResetStream,
              throttle429Ms: 2500,
              logPrefix: '[Stream Fallback]'
          });
          if (shouldStopChain) {
              shouldStopChainAfterModel = true;
          }
          break;
      }
    }

    if (shouldStopChainAfterModel) {
        break;
    }
  }

  apiRunningService.stop();
  fallbackEventService.stop();
  if (lastError && lastError.message !== "AbortError") {
      console.warn("All models in stream fallback chain failed:", lastError?.message || lastError);
  }

  // KHI FALLBACK TRỐNG/TẮT HOẶC TẤT CẢ MODEL ĐỀU LỖI -> HIỆN MODAL YÊU CẦU CHỌN MODEL CHẠY TIẾP
  if (!disableFallback && lastError && lastError.message !== "AbortError") {
      let currentPromptModel = modelChain[modelChain.length - 1] || modelName;
      let promptAttempts = 0;
      const failedSummary = buildFailedChainSummary(modelChain);

      while (promptAttempts < 3) {
          promptAttempts++;
          const availableList = (settings.availableModels && settings.availableModels.length > 0)
              ? settings.availableModels
              : ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.6-flash', 'gemini-3.5-flash'];

          const parsedErr = parseApiError(lastError, currentPromptModel);
          const selectedModel = await fallbackPromptService.requestModelSelection(
              parsedErr,
              availableList,
              failedSummary
          );

          if (!selectedModel) {
              // Người dùng chọn Hủy ("Không") -> Hủy bỏ cuộc gọi API
              break;
          }

          console.log(`[Stream Fallback Prompt] Người dùng chọn model chạy lại: ${selectedModel}`);
          currentPromptModel = selectedModel;

          try {
              if (onResetStream) {
                  onResetStream();
              }
              return await generateGameResponseStream(
                  prompt,
                  selectedModel,
                  onChunk,
                  signal,
                  onModelUsed,
                  systemInstruction,
                  useGoogleSearch,
                  category,
                  onResetStream,
                  responseMimeType,
                  purpose,
                  enablePrefill,
                  prefillModelText,
                  true
              );
          } catch (retryErr: any) {
              lastError = retryErr;
          }
      }
  }

  let friendlyError = lastError;
  const errText = lastError instanceof Error ? lastError.message : String(lastError || "");
  if (errText.includes("暂无可用凭证") || (lastError && typeof lastError === 'object' && JSON.stringify(lastError).includes("暂无可用凭证"))) {
       friendlyError = new Error("Thông báo từ Proxy: 'Tài khoản/Key không khả dụng hoặc hết số dư' (暂无可用凭证). Vui lòng kiểm tra lại cấu hình Proxy URL, Proxy Key trong phần 'Cài đặt' hoặc đổi sang 'Key Hệ thống' / 'Key Cá nhân' hợp lệ.");
  } else if (lastError?.message?.includes("429") || lastError?.status === 429) {
       friendlyError = new Error("Hệ thống đang bận (429). Vui lòng thử lại sau giây lát.");
  }
  throw friendlyError || new Error("Tất cả model dự phòng đều thất bại.");
}
