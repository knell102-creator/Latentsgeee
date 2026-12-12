import { GoogleGenAI } from "@google/genai";
import { WorldSettings, ParsedAiResponse } from '../types';
import { PROMPT_FUNCTIONS } from '../prompts';
import { 
  getTonePrompt, 
  getEnforcedSystemInstruction, 
  parseAiResponseText, 
  getApiSettings, 
  rotationIndices 
} from './geminiService';
import { getCurrentlyUsedApiKeyByCategory } from './apiService';
import { SystemRegexService } from './SystemRegexService';
import { getAiClient } from './aiClient';
import { getModelChainForTask, TaskCategory, setLastSuccessfulModel, createFallbackKeyRotator, isInvalidKeyError, isRateLimitError } from '../utils/modelFallback';
import { apiKeyManager } from '../utils/apiKeyManager';
import { apiRunningService } from './apiRunningService';
import { fallbackEventService } from './fallbackEventService';
import { fallbackPromptService } from './fallbackPromptService';
import { parseApiError } from '../utils/apiErrorParser';
import { sanitizeSearchConfig, isGoogleSearchSupported } from '../utils/searchGuard';
import { globalApiQueue } from './ai/globalApiQueue';
import { removeTuongThanTag } from '../utils/xmlSanitizerUtils';
import { PrefillPayloadBuilder } from './ai/PrefillPayloadBuilder';
import { applyThinkingConfig } from '../utils/thinkingLevelUtils';
import { advanceModelAndKeyOnError, buildFailedChainSummary } from '../utils/standardFallbackHelper';
import {
  isNarrativeStructuredEligible,
  NARRATIVE_STRUCTURED_RESPONSE_SCHEMA,
  StructuredStreamXmlAdapter,
  finalizeStructuredNarrativeOutput,
} from './ai/StructuredNarrativeHelper';
import { executeProtocolAwareStream, shouldUseOpenAiV1Transport } from './ai/apiProtocolRouter';

/**
 * Service xử lý lượt kể chuyện mở đầu (Lượt 0 - Initial Turn)
 * Áp dụng chuẩn @google/genai TypeScript SDK mới nhất, Dual-Stage Google Search và Hàng đợi GlobalApiQueue.
 */
export async function generateInitialStoryStream(
  worldConfig: WorldSettings,
  onPromptLog?: (p: string) => void,
  onChunk?: (text: string) => void,
  signal?: AbortSignal,
  onResetStream?: () => void
): Promise<{ response: ParsedAiResponse; rawText: string }> {
  const startTime = Date.now();
  const category: TaskCategory = 'main';
  const settings = getApiSettings();
  const purpose = 'Khởi tạo lời kể mở đầu (Lượt 0)';

  const { perspectiveMode, model, useDeepReasoning, slowThinking, useExclusiveAccessoryPrompt, isSuperManualMode } = settings;
  const prompt = PROMPT_FUNCTIONS.initial(worldConfig, perspectiveMode, useExclusiveAccessoryPrompt, isSuperManualMode) + getTonePrompt(worldConfig.storyTone || "");
  const systemInstruction = getEnforcedSystemInstruction(false, 1100, 1500, false, { worldConfig } as any, undefined, useDeepReasoning, slowThinking);

  if (onPromptLog) {
    onPromptLog(prompt);
  }

  const optimizedPrompt = SystemRegexService.processSystemPrompt(prompt);
  const useGoogleSearch = worldConfig?.useRemoteCanon ? false : true;

  // Lấy chuỗi Fallback Model Chain cho 'main'
  const modelChain = getModelChainForTask(category, settings, model);
  if (!modelChain || modelChain.length === 0) {
    throw new Error("Không có model nào khả dụng trong chuỗi fallback cho lượt khởi đầu.");
  }

  const isProxy = settings.apiKeySource === 'proxy';
  let primaryApiKey = '';
  if (settings.apiKeySource === 'system') {
    primaryApiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || "system-proxy-key";
  } else if (isProxy) {
    primaryApiKey = settings.proxyKey || 'dummy-key';
  } else {
    primaryApiKey = getCurrentlyUsedApiKeyByCategory(category) || '';
  }

  const allUserKeys = (settings.userApiKeys || []).filter(k => k && k.trim() !== '');
  const validUserKeys = apiKeyManager.filterValidKeys(allUserKeys);

  const keyRotator = createFallbackKeyRotator(settings, primaryApiKey);
  let lastError: any = null;
  let successfulModel = '';
  let finalRawText = '';

  let attemptCount = 0;

  for (let i = 0; i < modelChain.length; i++) {
    const currentModel = modelChain[i];
    const keyInfo = keyRotator.getCurrentKey();
    if (!keyInfo) {
      break;
    }
    const { apiKey: currentApiKey, apiKeyLabel } = keyInfo;

      const useStructuredNarrative = isNarrativeStructuredEligible({
        modelName: currentModel,
        prompt: optimizedPrompt,
        systemInstruction,
        enableNarrativeStructured: true,
      });
      const enableSearch = !useStructuredNarrative && useGoogleSearch && isGoogleSearchSupported(currentModel);
      const protocolRoute = shouldUseOpenAiV1Transport(currentModel, settings, category, currentApiKey);
      const isPrefillEligible = !isProxy && !protocolRoute.useV1 && !useStructuredNarrative && !!settings.useAiOath && !PrefillPayloadBuilder.isNoPrefillTargetModel(currentModel) && PrefillPayloadBuilder.isPrefillEligible(currentModel, undefined, isProxy);

      const contents = PrefillPayloadBuilder.buildContents({
        prompt: optimizedPrompt,
        enablePrefill: isPrefillEligible,
        enableUserAnchor: !useStructuredNarrative && !!settings.useAiOath,
        enableFewShotMultiTurn: useStructuredNarrative,
        modelName: currentModel,
        prefillModelText: PrefillPayloadBuilder.DEFAULT_PREFILL_TEXT,
        isProxy: isProxy || protocolRoute.useV1
      });

      const currentTaskId = apiRunningService.start(
        currentModel,
        apiKeyLabel,
        purpose,
        JSON.stringify({ promptPreview: optimizedPrompt.slice(0, 120), systemInstruction: !!systemInstruction, search: enableSearch, structured: useStructuredNarrative })
      );

      try {
        if (attemptCount > 0) {
          onResetStream?.();
        }
        attemptCount++;

      const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`${apiKeyLabel} : ${currentModel} : ${elapsedSec}s : ${purpose} (Search: ${enableSearch}${useStructuredNarrative ? ', Structured+FewShot' : ''}) : /services/initialStoryStreamService.ts`);

      const ai = getAiClient(settings, currentApiKey, category);
          const baseConfig: any = {
            systemInstruction: systemInstruction || undefined
          };

          if (useStructuredNarrative) {
            baseConfig.responseMimeType = "application/json";
            baseConfig.responseSchema = NARRATIVE_STRUCTURED_RESPONSE_SCHEMA;
          } else if (enableSearch) {
            baseConfig.tools = [{ googleSearch: {} }];
          }

          const configWithThinking = applyThinkingConfig(currentModel, baseConfig, settings);
          const config = sanitizeSearchConfig(currentModel, configWithThinking);

          // Đưa vào Global API Queue để điều tiết lưu lượng & định tuyến /v1 vs /v1beta
          const resultStream = await globalApiQueue.enqueue(async () => {
            return await executeProtocolAwareStream({
              ai,
              modelName: currentModel,
              contents,
              config,
              settings,
              category,
              apiKeyOverride: currentApiKey,
              signal,
              purpose,
              callerFile: 'services/initialStoryStreamService.ts',
            });
          }, 0);

          let fullText = '';
          let receivedAnyChunk = false;
          const structuredAdapter = useStructuredNarrative ? new StructuredStreamXmlAdapter() : null;
          try {
            for await (const chunk of resultStream) {
              if (signal?.aborted) {
                throw new Error('Yêu cầu tạo lượt mở đầu đã bị hủy.');
              }
              if (structuredAdapter) {
                const rawChunk = chunk.text || '';
                if (rawChunk) {
                  receivedAnyChunk = true;
                  const xmlChunk = structuredAdapter.pushChunk(rawChunk);
                  if (xmlChunk && onChunk) {
                    onChunk(xmlChunk);
                  }
                }
              } else {
                const chunkText = removeTuongThanTag(chunk.text || '');
                if (chunkText) {
                  receivedAnyChunk = true;
                  fullText += chunkText;
                  if (onChunk) {
                    onChunk(chunkText);
                  }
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
            console.warn(`[initialStoryStreamService] Phát hiện lỗi cắt đoạn SSE (${iterMsg}). Đang phục hồi...`);
            if (!receivedAnyChunk) {
              const singleRes = await ai.models.generateContent({
                model: currentModel,
                contents,
                config
              });
              const rawSingleText = singleRes.text || '';
              if (structuredAdapter && rawSingleText) {
                const xmlChunk = structuredAdapter.pushChunk(rawSingleText);
                if (xmlChunk && onChunk) {
                  onChunk(xmlChunk);
                }
              } else {
                const text = removeTuongThanTag(rawSingleText);
                fullText = text;
                if (text && onChunk) {
                  onChunk(text);
                }
              }
            }
          }

          if (structuredAdapter) {
            fullText = finalizeStructuredNarrativeOutput(
              structuredAdapter.getRawJson(),
              structuredAdapter.getXmlOutput()
            );
          }

          const cleanFullText = removeTuongThanTag(fullText);
          if (!cleanFullText || cleanFullText.trim() === '') {
            throw new Error('Phản hồi từ AI rỗng sau khi hoàn tất stream lượt mở đầu.');
          }

          apiRunningService.stop(currentTaskId, cleanFullText);
          fallbackEventService.stop();
          setLastSuccessfulModel(category, currentModel);

      keyRotator.onSuccess(currentApiKey);

      successfulModel = currentModel;
      finalRawText = cleanFullText;
      break; // Thành công, thoát vòng lặp modelChain
    } catch (error: any) {
      apiRunningService.stop(currentTaskId, `Lỗi: ${error?.message || error}`);
      console.warn(`[Initial Turn Stream Fallback] Model ${currentModel} (${apiKeyLabel}, Search: ${enableSearch}) gặp lỗi:`, error?.message || error);
      lastError = error;

      const is400 = isInvalidKeyError(error);
      const is429 = isRateLimitError(error);

      const { shouldStopChain } = await advanceModelAndKeyOnError({
        error,
        currentModel,
        nextModel: modelChain[i + 1],
        modelIndex: i,
        totalModels: modelChain.length,
        activeKey: currentApiKey,
        keyRotator,
        is400,
        is429,
        throttle429Ms: 2500,
        logPrefix: '[Initial Turn Stream Fallback]'
      });
      if (shouldStopChain) {
        break;
      }
    }
  }

  // Nếu duyệt hết chain mà vẫn lỗi, cho phép chọn model chạy lại
  if (!finalRawText && lastError) {
    fallbackEventService.stop();
    console.error('[Initial Turn Stream Fallback] Toàn bộ model và key trong fallback chain đều thất bại.', lastError);

    let promptAttempts = 0;
    while (promptAttempts < 2) {
      promptAttempts++;
      const availableList = (settings.availableModels && settings.availableModels.length > 0)
        ? settings.availableModels
        : ['gemini-flash-latest', 'gemini-flash-lite-latest'];

      const parsedErr = parseApiError(lastError, modelChain[modelChain.length - 1] || 'gemini-flash-latest');
      const selectedModel = await fallbackPromptService.requestModelSelection(
        parsedErr,
        availableList,
        buildFailedChainSummary(modelChain)
      );

      if (!selectedModel) break;

      onResetStream?.();
      const manualApiKey = isProxy ? 'dummy-key' : (getCurrentlyUsedApiKeyByCategory(category) || '');
      const manualAi = getAiClient(settings, manualApiKey, category);
      const manualTaskId = apiRunningService.start(selectedModel, isProxy ? 'Proxy API' : 'Manual Selection', purpose, 'Manual Retry');

      try {
        const useRetryStructured = isNarrativeStructuredEligible({
          modelName: selectedModel,
          prompt: optimizedPrompt,
          systemInstruction,
          enableNarrativeStructured: true,
        });
        const retryProtocolRoute = shouldUseOpenAiV1Transport(selectedModel, settings, category, manualApiKey);
        const contents = PrefillPayloadBuilder.buildContents({
          prompt: optimizedPrompt,
          enablePrefill: !isProxy && !retryProtocolRoute.useV1 && !useRetryStructured && !!settings.useAiOath && !PrefillPayloadBuilder.isNoPrefillTargetModel(selectedModel) && PrefillPayloadBuilder.isPrefillEligible(selectedModel, undefined, isProxy),
          enableUserAnchor: !useRetryStructured && !!settings.useAiOath,
          enableFewShotMultiTurn: useRetryStructured,
          modelName: selectedModel,
          prefillModelText: PrefillPayloadBuilder.DEFAULT_PREFILL_TEXT,
          isProxy: isProxy || retryProtocolRoute.useV1
        });

        const retryBaseConfig: any = {
          systemInstruction: systemInstruction || undefined
        };
        if (useRetryStructured) {
          retryBaseConfig.responseMimeType = "application/json";
          retryBaseConfig.responseSchema = NARRATIVE_STRUCTURED_RESPONSE_SCHEMA;
        }
        const retryConfig = applyThinkingConfig(selectedModel, retryBaseConfig, settings);

        const resultStream = await globalApiQueue.enqueue(async () => {
          return await executeProtocolAwareStream({
            ai: manualAi,
            modelName: selectedModel,
            contents,
            config: retryConfig,
            settings,
            category,
            apiKeyOverride: manualApiKey,
            signal,
            purpose: `${purpose} (Manual Retry)`,
            callerFile: 'services/initialStoryStreamService.ts',
          });
        }, 0);

        let fullText = '';
        const retryStructuredAdapter = useRetryStructured ? new StructuredStreamXmlAdapter() : null;
        for await (const chunk of resultStream) {
          if (retryStructuredAdapter) {
            const rawChunk = chunk.text || '';
            if (rawChunk) {
              const xmlChunk = retryStructuredAdapter.pushChunk(rawChunk);
              if (xmlChunk && onChunk) onChunk(xmlChunk);
            }
          } else {
            const chunkText = removeTuongThanTag(chunk.text || '');
            fullText += chunkText;
            if (chunkText && onChunk) onChunk(chunkText);
          }
        }

        if (retryStructuredAdapter) {
          fullText = finalizeStructuredNarrativeOutput(
            retryStructuredAdapter.getRawJson(),
            retryStructuredAdapter.getXmlOutput()
          );
        }

        const cleanFullText = removeTuongThanTag(fullText);
        apiRunningService.stop(manualTaskId, cleanFullText);
        successfulModel = selectedModel;
        finalRawText = cleanFullText;
        lastError = null;
        break;
      } catch (retryErr: any) {
        lastError = retryErr;
        apiRunningService.stop(manualTaskId, `Lỗi thử lại: ${retryErr.message}`);
      }
    }

    if (!finalRawText) {
      throw lastError;
    }
  }

  const parsedResponse = parseAiResponseText(finalRawText);
  const sanitizedNarration = SystemRegexService.sanitizeAiResponse(parsedResponse.narration);
  return {
    response: { ...parsedResponse, narration: sanitizedNarration, modelUsed: successfulModel },
    rawText: finalRawText
  };
}
