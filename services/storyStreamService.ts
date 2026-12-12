import { getAiClient } from './aiClient';
import { getApiSettings, getCurrentlyUsedApiKeyByCategory, rotationIndices } from './apiService';
import { constructStandardTurnPromptPayload, parseAiResponseText, getCurrentlyUsedApiKey } from './geminiService';
import { KnowledgeBase, PlayerActionInputType, ResponseLength } from '../types';
import { apiRunningService } from './apiRunningService';
import { fallbackPromptService } from './fallbackPromptService';
import { parseApiError } from '../utils/apiErrorParser';
import { removeTuongThanTag } from '../utils/xmlSanitizerUtils';
import { PrefillPayloadBuilder } from './ai/PrefillPayloadBuilder';
import { getModelChainForTask, setLastSuccessfulModel, createFallbackKeyRotator, isInvalidKeyError, isRateLimitError } from "../utils/modelFallback";
import { apiKeyManager } from "../utils/apiKeyManager";
import { fallbackEventService } from "./fallbackEventService";
import { replaceStoryKeywords } from '../utils/storyKeywordReplacer';
import { applyThinkingConfig } from '../utils/thinkingLevelUtils';
import { advanceModelAndKeyOnError, buildFailedChainSummary } from '../utils/standardFallbackHelper';
import {
  isNarrativeStructuredEligible,
  NARRATIVE_STRUCTURED_RESPONSE_SCHEMA,
  StructuredStreamXmlAdapter,
  finalizeStructuredNarrativeOutput,
} from './ai/StructuredNarrativeHelper';
import { UNIVERSE_TRANSITION_PREFILL_TEXT } from './universeTransitionService';
import { hasTruncatedDialogueBeforeContentClose } from './ai/XmlFewShotNarrativeHelper';
import { executeProtocolAwareStream, shouldUseOpenAiV1Transport } from './ai/apiProtocolRouter';

export interface StoryStreamCallbacks {
  onChunk: (chunk: string) => void;
  onMetadata?: (meta: { duration: string; model: string; apiKeyLabel: string; purpose: string }) => void;
  onError?: (err: any) => void;
}

export async function streamNextTurn(
  knowledgeBase: KnowledgeBase, 
  playerAction: string,
  inputType: PlayerActionInputType,
  responseLength: ResponseLength,
  currentPageMessagesLog: string = "",
  previousPageSummaries: string[] = [],
  lastNarrationFromPreviousPage?: string,
  retrievedContext?: string,
  callbacks?: StoryStreamCallbacks,
  onPromptConstructedForLog?: (prompt: string) => void,
  signal?: AbortSignal,
  dynamicContextLayers?: { priority: number; content: string }[],
  onResetStream?: () => void,
  customPromptOverride?: string,
  customModelOverride?: string
): Promise<{response: any, rawText: string}> {
  
  const startTime = Date.now();
  const settings = getApiSettings();
  let apiKey = '';
  let apiKeyLabel = '';
  const purpose = 'Tạo lời kể truyện';
    
  if (settings.apiKeySource === 'system') {
      apiKeyLabel = 'Key Hệ Thống';
      apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || "system-proxy-key";
  } else if (settings.apiKeySource === 'proxy') {
      apiKeyLabel = 'Proxy API';
      apiKey = settings.proxyKey || 'dummy-key';
  } else {
      apiKey = getCurrentlyUsedApiKeyByCategory('main') || '';
      if (!apiKey) throw new Error("Chưa có API Key hợp lệ.");
      const keys = (settings.userApiKeys || []).filter(k => k && k.trim() !== '');
      const kIdx = keys.indexOf(apiKey);
      apiKeyLabel = kIdx !== -1 ? `API Key #${kIdx + 1}` : 'Key Cá Nhân';
  }

  // Update narrative arc state machine
  if (!knowledgeBase.arcState) {
      knowledgeBase.arcState = { phase: 'cooldown', turnCount: 0, targetEvent: null, questIssued: false, originalTimelineIndex: 0, originalEventResolved: false };
  }
  let arc = knowledgeBase.arcState;
  arc.turnCount += 1;
  if (arc.phase === 'cooldown' && arc.turnCount >= 3) {
      arc.phase = 'buildup';
      arc.turnCount = 1;
      arc.questIssued = false;
  } else if (arc.phase === 'buildup' && arc.turnCount >= 5) {
      arc.phase = 'active';
      arc.turnCount = 1;
  }

  // 1. Giữ nguyên hoàn toàn logic gen Prompt
  const payload = await constructStandardTurnPromptPayload(
    knowledgeBase, playerAction, inputType, responseLength,
    currentPageMessagesLog, previousPageSummaries, lastNarrationFromPreviousPage, retrievedContext,
    onPromptConstructedForLog, dynamicContextLayers
  );

  let finalPromptToSend = customPromptOverride || payload.optimizedPrompt;
  if (payload.systemInstruction) {
    payload.systemInstruction = replaceStoryKeywords(payload.systemInstruction);
  }

  let lastError: any = null;
  let fullText = '';
  const modelChain = getModelChainForTask('main', settings, customModelOverride);
  const keyRotator = createFallbackKeyRotator(settings, apiKey);
  const isProxy = settings.apiKeySource === 'proxy';
  const shouldUsePrefill = !!settings.useAiOath;
  const isUniverseTransitionTurn = !!payload.isUniverseTransition;
  const allowThinkingAnchor = shouldUsePrefill && !payload.isOocAction && responseLength !== 'dialogue';
  const allowNarrativeStructured = !payload.isOocAction && responseLength !== 'dialogue';
  const prefillModelText = isUniverseTransitionTurn
    ? UNIVERSE_TRANSITION_PREFILL_TEXT
    : PrefillPayloadBuilder.DEFAULT_PREFILL_TEXT;

  let attemptCount = 0;

  for (let i = 0; i < modelChain.length; i++) {
    const currentModel = modelChain[i];
    const keyInfo = keyRotator.getCurrentKey();
    if (!keyInfo) {
      break;
    }
    const { apiKey: apiKeyToUse, apiKeyLabel: apiKeyLabelToUse } = keyInfo;
      
      const ai = getAiClient(settings, apiKeyToUse, 'main');
      const protocolRoute = shouldUseOpenAiV1Transport(currentModel, settings, 'main', apiKeyToUse);
      const useStructuredNarrative = isNarrativeStructuredEligible({
        modelName: currentModel,
        prompt: finalPromptToSend,
        systemInstruction: payload.systemInstruction,
        enableNarrativeStructured: allowNarrativeStructured,
      });
      const isPrefillEligible = !isProxy && !protocolRoute.useV1 && !useStructuredNarrative && allowThinkingAnchor && !PrefillPayloadBuilder.isNoPrefillTargetModel(currentModel) && PrefillPayloadBuilder.isPrefillEligible(currentModel, undefined, isProxy);
      const contents = PrefillPayloadBuilder.buildContents({
        prompt: finalPromptToSend,
        enablePrefill: isPrefillEligible,
        enableUserAnchor: !useStructuredNarrative && allowThinkingAnchor,
        enableFewShotMultiTurn: useStructuredNarrative && !isUniverseTransitionTurn,
        modelName: currentModel,
        prefillModelText: prefillModelText,
        isProxy: isProxy || protocolRoute.useV1
      });
      fullText = isPrefillEligible ? prefillModelText : '';

      const requestPayloadStr = JSON.stringify(contents, null, 2);
      const currentTaskId = apiRunningService.start(currentModel, apiKeyLabelToUse, purpose, requestPayloadStr);
      let debugReasoningText = '';

      try {
        if (onResetStream && attemptCount > 0) {
            onResetStream();
        }
        attemptCount++;

        const elapsedSeconds = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
        console.log(`[API CALL INFO] Source: ${settings.apiKeySource} | ${apiKeyLabelToUse} : ${currentModel} : ${elapsedSeconds} : ${purpose}${useStructuredNarrative ? ' [Structured+FewShot]' : ''} : services/storyStreamService.ts`);

        if (isPrefillEligible) {
          const cleanPrefill = removeTuongThanTag(prefillModelText);
          if (cleanPrefill && callbacks?.onChunk) {
            callbacks.onChunk(cleanPrefill);
          }
        }

        const apiTimeout = (settings.apiTimeout || 60) * 1000;
        let contentTimeoutId: NodeJS.Timeout | null = null;
        const clearContentTimeout = () => {
          if (contentTimeoutId) {
            clearTimeout(contentTimeoutId);
            contentTimeoutId = null;
          }
        };

        const timeoutPromise = new Promise<never>((_, reject) => {
          contentTimeoutId = setTimeout(() => {
            reject(new Error(`Timeout: AI không xuất hiện văn bản cốt truyện (🖋️) sau ${settings.apiTimeout || 60}s. Tự động chuyển sang model tiếp theo.`));
          }, apiTimeout);
        });

        const streamPromise = (async () => {
          let result: any;
          const baseConfig: Record<string, any> = payload.systemInstruction
            ? { systemInstruction: payload.systemInstruction }
            : {};
          if (useStructuredNarrative) {
            baseConfig.responseMimeType = "application/json";
            baseConfig.responseSchema = NARRATIVE_STRUCTURED_RESPONSE_SCHEMA;
          }
          const requestConfig = applyThinkingConfig(
            currentModel,
            baseConfig,
            settings
          );
          const hasConfig = Object.keys(requestConfig).length > 0;
          result = await executeProtocolAwareStream({
            ai,
            modelName: currentModel,
            contents,
            config: hasConfig ? requestConfig : undefined,
            settings,
            category: 'main',
            apiKeyOverride: apiKeyToUse,
            signal,
            timeoutMs: apiTimeout,
            purpose,
            callerFile: 'services/storyStreamService.ts',
          });

          if (!isPrefillEligible) {
            fullText = '';
          } else {
            fullText = prefillModelText;
          }

          const deduplicationState = { buffer: '', hasStripped: false };
          const structuredAdapter = useStructuredNarrative ? new StructuredStreamXmlAdapter() : null;
          let receivedAnyStreamChunk = false;

          try {
            for await (const chunk of result) {
              const chunkParts = chunk?.candidates?.[0]?.content?.parts;
              if (Array.isArray(chunkParts)) {
                for (const p of chunkParts) {
                  if (p?.thought && typeof p?.text === 'string' && p.text && debugReasoningText.length < 2000) {
                    debugReasoningText += p.text.slice(0, 2000 - debugReasoningText.length);
                  }
                }
              }

              if (structuredAdapter) {
                const rawChunkText = chunk.text || '';
                if (rawChunkText) {
                  receivedAnyStreamChunk = true;
                  const xmlChunk = structuredAdapter.pushChunk(rawChunkText);
                  if (xmlChunk) {
                    clearContentTimeout();
                    callbacks?.onChunk(xmlChunk);
                  }
                }
              } else {
                let chunkText = removeTuongThanTag(chunk.text || '');
                if (isPrefillEligible) {
                  chunkText = PrefillPayloadBuilder.processDeduplicationChunk(chunkText, deduplicationState);
                }
                if (chunkText) {
                  receivedAnyStreamChunk = true;
                  fullText += chunkText;
                  clearContentTimeout();
                  callbacks?.onChunk(chunkText);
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
            console.warn(`[storyStreamService] Phát hiện lỗi cắt đoạn SSE (${iterMsg}). Đang phục hồi...`);
            if (!receivedAnyStreamChunk) {
              const singleRes = await ai.models.generateContent({
                model: currentModel,
                contents,
                config: hasConfig ? requestConfig : undefined,
              });
              const rawSingleText = singleRes.text || '';
              if (structuredAdapter && rawSingleText) {
                const xmlChunk = structuredAdapter.pushChunk(rawSingleText);
                if (xmlChunk) {
                  clearContentTimeout();
                  callbacks?.onChunk(xmlChunk);
                }
              } else {
                const text = removeTuongThanTag(rawSingleText);
                fullText = isPrefillEligible && !text.includes('<thinking>') ? (prefillModelText + text) : text;
                clearContentTimeout();
                if (text && callbacks?.onChunk) {
                  callbacks.onChunk(text);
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

          fullText = removeTuongThanTag(fullText);
          if (!fullText || fullText.trim() === "") {
            const emptyErr: any = new Error(
              debugReasoningText
                ? `Phản hồi kể truyện từ AI rỗng sau khi làm sạch (chỉ nhận được ${debugReasoningText.length} ký tự suy nghĩ, không có chính văn).`
                : "Phản hồi kể truyện từ AI rỗng sau khi làm sạch."
            );
            if (debugReasoningText) {
              emptyErr.reasoningPreview = debugReasoningText;
            }
            throw emptyErr;
          }
          if (isFaultyThinkingOnlyResponse(fullText)) {
            throw new Error("Phản hồi AI bị kẹt ở khối suy nghĩ (Thinking-only / Lỗi 429 giả định). Chuyển sang model fallback.");
          }
          return fullText;
        })();

        await Promise.race([streamPromise, timeoutPromise]);
        clearContentTimeout();
        apiRunningService.stop(currentTaskId, fullText);
        fallbackEventService.stop();
        setLastSuccessfulModel('main', currentModel);
        keyRotator.onSuccess(apiKeyToUse);
        
        callbacks?.onMetadata?.({
          duration: ((Date.now() - startTime) / 1000).toFixed(1) + 's',
          model: currentModel,
          apiKeyLabel: apiKeyLabelToUse,
          purpose: purpose
        });

        lastError = null;
        break; // Success! Exit modelChain loop

      } catch (error: any) {
        const reasoningNote = error?.reasoningPreview || debugReasoningText;
        const rawPreview = error?.rawResponsePreview;
        const diagParts = [`Lỗi: ${error?.message || error}`];
        if (reasoningNote) {
          diagParts.push(`[Reasoning thô nhận được (${reasoningNote.length} ký tự)]:\n${reasoningNote}`);
        }
        if (rawPreview) {
          diagParts.push(`[Dữ liệu thô /v1 nhận được]:\n${rawPreview}`);
        }
        apiRunningService.stop(currentTaskId, diagParts.join('\n\n'));
        console.warn(`[Story Stream] Model ${currentModel} (${apiKeyLabelToUse}) failed:`, error.message || error);
        lastError = error;

        if (error.message === "AbortError" || signal?.aborted) {
           break;
        }

        const is400 = isInvalidKeyError(error);
        const is429 = isRateLimitError(error);

        const { shouldStopChain } = await advanceModelAndKeyOnError({
            error,
            currentModel,
            nextModel: modelChain[i + 1],
            modelIndex: i,
            totalModels: modelChain.length,
            activeKey: apiKeyToUse,
            keyRotator,
            is400,
            is429,
            signal,
            onResetStream,
            throttle429Ms: 2500,
            logPrefix: '[Story Stream]'
        });
        if (shouldStopChain) {
            break;
        }
      }
  }

  // If we reach here and still have an error, all models in the chain failed
  if (lastError && lastError.message !== "AbortError") {
      fallbackEventService.stop();
      console.warn("All models in story stream fallback chain failed:", lastError?.message || lastError);

      let promptAttemptsManual = 0;
      while (promptAttemptsManual < 3) {
          promptAttemptsManual++;
          const availableList = (settings.availableModels && settings.availableModels.length > 0)
              ? settings.availableModels
              : ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.6-flash', 'gemini-3.5-flash'];

          const parsedErr = parseApiError(lastError, modelChain[modelChain.length - 1] || modelChain[0]);
          const selectedModel = await fallbackPromptService.requestModelSelection(
            parsedErr,
            availableList,
            buildFailedChainSummary(modelChain)
          );

          if (!selectedModel) break;

          console.log(`[Story Stream Fallback Prompt] Người dùng chọn model chạy lại: ${selectedModel}`);
          
          const manualApiKey = isProxy ? 'dummy-key' : (getCurrentlyUsedApiKeyByCategory('main') || '');
          const manualApiKeyLabel = isProxy ? 'Proxy API' : 'Manual Selection';
          const manualAi = getAiClient(settings, manualApiKey, 'main');
          const manualTaskId = apiRunningService.start(selectedModel, manualApiKeyLabel, purpose, "Manual Retry");
          let retryReasoningText = '';

          try {
              if (onResetStream) onResetStream();
              
              const useRetryStructured = isNarrativeStructuredEligible({
                modelName: selectedModel,
                prompt: finalPromptToSend,
                systemInstruction: payload.systemInstruction,
                enableNarrativeStructured: allowNarrativeStructured,
              });
              const retryProtocolRoute = shouldUseOpenAiV1Transport(selectedModel, settings, 'main', manualApiKey);
              const isRetryPrefillEligible = !isProxy && !retryProtocolRoute.useV1 && !useRetryStructured && allowThinkingAnchor && !PrefillPayloadBuilder.isNoPrefillTargetModel(selectedModel) && PrefillPayloadBuilder.isPrefillEligible(selectedModel, undefined, isProxy);
              const retryBaseConfig: Record<string, any> = payload.systemInstruction
                ? { systemInstruction: payload.systemInstruction }
                : {};
              if (useRetryStructured) {
                retryBaseConfig.responseMimeType = "application/json";
                retryBaseConfig.responseSchema = NARRATIVE_STRUCTURED_RESPONSE_SCHEMA;
              }
              const retryConfig = applyThinkingConfig(
                selectedModel,
                retryBaseConfig,
                settings
              );
              const result = await executeProtocolAwareStream({
                  ai: manualAi,
                  modelName: selectedModel,
                  contents: PrefillPayloadBuilder.buildContents({
                    prompt: finalPromptToSend,
                    enablePrefill: isRetryPrefillEligible,
                    enableUserAnchor: !useRetryStructured && allowThinkingAnchor,
                    enableFewShotMultiTurn: useRetryStructured,
                    modelName: selectedModel,
                    prefillModelText,
                    isProxy: isProxy || retryProtocolRoute.useV1
                  }),
                  config: Object.keys(retryConfig).length > 0 ? retryConfig : undefined,
                  settings,
                  category: 'main',
                  apiKeyOverride: manualApiKey,
                  signal,
                  purpose: `${purpose} (Manual Retry)`,
                  callerFile: 'services/storyStreamService.ts',
              });

              fullText = isRetryPrefillEligible ? prefillModelText : '';
              if (isRetryPrefillEligible) {
                  const cleanPrefill = removeTuongThanTag(prefillModelText);
                  if (cleanPrefill && callbacks?.onChunk) {
                      callbacks.onChunk(cleanPrefill);
                  }
              }
              const retryDeduplicationState = { buffer: '', hasStripped: false };
              const retryStructuredAdapter = useRetryStructured ? new StructuredStreamXmlAdapter() : null;
              for await (const chunk of result) {
                  const retryParts = chunk?.candidates?.[0]?.content?.parts;
                  if (Array.isArray(retryParts)) {
                      for (const p of retryParts) {
                          if (p?.thought && typeof p?.text === 'string' && p.text && retryReasoningText.length < 2000) {
                              retryReasoningText += p.text.slice(0, 2000 - retryReasoningText.length);
                          }
                      }
                  }
                  if (retryStructuredAdapter) {
                      const rawChunkText = chunk.text || '';
                      if (rawChunkText) {
                          const xmlChunk = retryStructuredAdapter.pushChunk(rawChunkText);
                          if (xmlChunk) {
                              callbacks?.onChunk?.(xmlChunk);
                          }
                      }
                  } else {
                      let chunkText = removeTuongThanTag(chunk.text || '');
                      if (isRetryPrefillEligible) {
                          chunkText = PrefillPayloadBuilder.processDeduplicationChunk(chunkText, retryDeduplicationState);
                      }
                      if (chunkText) {
                          fullText += chunkText;
                          callbacks?.onChunk?.(chunkText);
                      }
                  }
              }

              if (retryStructuredAdapter) {
                  fullText = finalizeStructuredNarrativeOutput(
                    retryStructuredAdapter.getRawJson(),
                    retryStructuredAdapter.getXmlOutput()
                  );
              }
              fullText = removeTuongThanTag(fullText);
              if (!fullText || fullText.trim() === "") {
                  const retryEmptyErr: any = new Error(
                    retryReasoningText
                      ? `Phản hồi kể truyện từ AI rỗng sau khi làm sạch (chỉ nhận được ${retryReasoningText.length} ký tự suy nghĩ, không có chính văn).`
                      : "Phản hồi kể truyện từ AI rỗng sau khi làm sạch."
                  );
                  if (retryReasoningText) {
                    retryEmptyErr.reasoningPreview = retryReasoningText;
                  }
                  throw retryEmptyErr;
              }
              apiRunningService.stop(manualTaskId, fullText);
              fallbackEventService.stop();
              lastError = null;
              break;
          } catch (retryErr: any) {
              lastError = retryErr;
              const retryReasoningNote = retryErr?.reasoningPreview || retryReasoningText;
              const retryRawPreview = retryErr?.rawResponsePreview;
              const retryDiagParts = [`Lỗi thử lại: ${retryErr?.message || retryErr}`];
              if (retryReasoningNote) {
                retryDiagParts.push(`[Reasoning thô nhận được (${retryReasoningNote.length} ký tự)]:\n${retryReasoningNote}`);
              }
              if (retryRawPreview) {
                retryDiagParts.push(`[Dữ liệu thô /v1 nhận được]:\n${retryRawPreview}`);
              }
              apiRunningService.stop(manualTaskId, retryDiagParts.join('\n\n'));
          }
      }
  }

  if (lastError) {
    callbacks?.onError?.(lastError);
    throw lastError;
  }

  // Handle narrative arc state machine based on response
  if (fullText.includes('[ARC_RESOLVED]')) {
      knowledgeBase.arcState = {
          phase: 'cooldown',
          turnCount: 0,
          targetEvent: null,
          questIssued: false
      };
  } else if (arc.phase === 'buildup' && arc.turnCount === 1) {
      const eventMatch = fullText.match(/\[QUEST_ASSIGNED:\s*([^|\]]+)/);
      if (eventMatch && eventMatch[1]) {
          arc.targetEvent = eventMatch[1].trim();
          arc.questIssued = true;
      }
  } else if (arc.phase === 'active' && arc.turnCount >= 5 && fullText.includes('[COMBAT_END]')) {
      knowledgeBase.arcState = {
          phase: 'cooldown',
          turnCount: 0,
          targetEvent: null,
          questIssued: false
      };
  }

  // 3. Xử lý parse text cuối cùng cho Game Loop
  const parsedResponse = parseAiResponseText(fullText);
  return { response: parsedResponse, rawText: fullText };
}

/**
 * Kiểm tra xem phản hồi có phải là response lỗi chỉ có thinking header / bị treo (ví dụ chỉ có <thinking>[], [1] SYSTEM INIT & SYNC...)
 * và hoàn toàn không có phần narration hoặc content thực sự không.
 */
export const isFaultyThinkingOnlyResponse = (text: string): boolean => {
  if (!text) return false;
  const trimmed = text.trim();
  const hasThinking = trimmed.includes('<thinking>') || trimmed.includes('[1] SYSTEM INIT & SYNC');
  const hasContentTag = trimmed.includes('<content>') || trimmed.includes('</content>');
  
  const nonThinkingPart = trimmed
    .replace(/<thinking>[\s\S]*?<\/thinking>/gi, '')
    .replace(/<\/?thinking>/gi, '')
    .replace(/\[\d+\][\s\S]*?(?=\[|$)/g, '')
    .trim();

  const isOnlyThinking = hasThinking && (!hasContentTag || nonThinkingPart.length < 30 || (trimmed.startsWith('<thinking>') && !trimmed.includes('</content>') && (trimmed.includes('[1] SYSTEM INIT & SYNC') || trimmed.includes('[]'))));
  return isOnlyThinking;
};

/**
 * Kiểm tra xem phản hồi thô có bị đứt đoạn hay không.
 * Tiêu chuẩn: Kiểm tra sự tồn tại của thẻ đóng </content>.
 * Nếu không có </content> (kể cả trường hợp có mở <content> mà chưa đóng,
 * hoặc trường hợp AI quên không xuất <content> từ đầu) -> coi là đứt đoạn.
 */
export const isNarrationTextIncomplete = (rawText: string): boolean => {
  if (!rawText || rawText.trim().length === 0) return true;
  if (!rawText.includes('</content>')) return true;
  if (hasTruncatedDialogueBeforeContentClose(rawText)) return true;
  return false;
};

/**
 * Gọi thêm một lượt API bù đắp để AI viết tiếp cho trọn vẹn lời kể bị đứt đoạn.
 */
export async function streamNarrationContinuation(
  currentPartialText: string,
  callbacks?: StoryStreamCallbacks,
  signal?: AbortSignal,
  customModelOverride?: string,
  turnContextParams?: {
    knowledgeBase?: KnowledgeBase;
    playerAction?: string;
    inputType?: PlayerActionInputType;
    responseLength?: ResponseLength;
    currentPageMessagesLog?: string;
    previousPageSummaries?: string[];
    lastNarrationFromPreviousPage?: string;
    retrievedContext?: string;
    dynamicContextLayers?: { priority: number; content: string }[];
  }
): Promise<{ text: string }> {
  const settings = getApiSettings();
  let apiKey = '';
  let apiKeyLabel = '';
  const purpose = 'Bù đắp lời kể bị đứt đoạn';

  if (settings.apiKeySource === 'system') {
    apiKeyLabel = 'Key Hệ Thống';
    apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY || "system-proxy-key";
  } else if (settings.apiKeySource === 'proxy') {
    apiKeyLabel = 'Proxy API';
    apiKey = settings.proxyKey || 'dummy-key';
  } else {
    apiKey = getCurrentlyUsedApiKeyByCategory('main') || '';
    if (!apiKey) throw new Error("Chưa có API Key hợp lệ để bù đắp lời kể.");
    const keys = (settings.userApiKeys || []).filter(k => k && k.trim() !== '');
    const kIdx = keys.indexOf(apiKey);
    apiKeyLabel = kIdx !== -1 ? `API Key #${kIdx + 1}` : 'Key Cá Nhân';
  }

  // Lấy đoạn đuôi tối đa 2500 ký tự để làm mốc tiếp nối
  const isTruncatedDialogue = hasTruncatedDialogueBeforeContentClose(currentPartialText);
  const textBeforePrematureClose = isTruncatedDialogue
    ? currentPartialText.slice(0, currentPartialText.lastIndexOf('</content>')).trimEnd()
    : currentPartialText;
  const tailLength = Math.min(textBeforePrematureClose.length, 2500);
  const tailSnippet = textBeforePrematureClose.slice(-tailLength);

  const continuationNotice = `

[THÔNG BÁO TỰ ĐỘNG TỪ HỆ THỐNG - SỰ CỐ ĐỨT ĐOẠN PHẢN HỒI]:
Bạn đã gặp vấn đề không mong muốn nên bị đứt đoạn nội dung giữa chừng. 
Dưới đây là TOÀN BỘ NỘI DUNG BẠN ĐÃ VIẾT DỞ TRONG LƯỢT NÀY:
"""
...${tailSnippet}
"""

NHIỆM VỤ TIẾP NỐI BẮT BUỘC:
1. Hãy VIẾT TIẾP NỐI NGAY TỪ CÂU CUỐI CÙNG của nội dung đã viết ở trên cho đủ và trọn vẹn mạch truyện.
2. TUYỆT ĐỐI KHÔNG lặp lại bất kỳ câu chữ nào đã xuất hiện ở đoạn trên.
3. KHÔNG mở lại thẻ <thinking> hay thẻ <content> nữa. Tiếp tục văn cảnh lời kể ngay lập tức.
4. KHI HOÀN THÀNH LỜI KỂ, BẮT BUỘC PHẢI XUẤT THẺ ĐÓNG </content>.
5. Ngay sau thẻ đóng </content>, xuất thẻ <bối cảnh>...</bối cảnh> (1-2 câu mô tả ngắn gọn thể loại/thời đại, kiến trúc và phong cách trang phục), sau đó xuất tiếp khối thẻ <update_data>...</update_data> và các lựa chọn <choice>...</choice> theo đúng cấu trúc tiêu chuẩn.${isTruncatedDialogue ? '\n6. ĐẶC BIỆT: Đoạn trên đang bị ngắt ngay tại thẻ mở thoại chưa hoàn chỉnh (dạng ##id|emoji|). Hãy viết tiếp ngay phần lời thoại trong ngoặc kép và đóng ## (ví dụ "Lời thoại..."##), sau đó viết tiếp phần dẫn chuyện/thoại còn lại cho trọn vẹn rồi mới đóng </content>.' : ''}`;

  let finalPromptToSend = `[YÊU CẦU TIẾP TỤC HOÀN THÀNH LỜI KỂ]${continuationNotice}`;
  let systemInstruction: string | undefined = undefined;

  if (turnContextParams?.knowledgeBase) {
    const combinedAction = `${turnContextParams.playerAction || ""}${continuationNotice}`;
    const payload = await constructStandardTurnPromptPayload(
      turnContextParams.knowledgeBase,
      combinedAction,
      turnContextParams.inputType || 'action',
      turnContextParams.responseLength || 'short',
      turnContextParams.currentPageMessagesLog || "",
      turnContextParams.previousPageSummaries || [],
      turnContextParams.lastNarrationFromPreviousPage,
      turnContextParams.retrievedContext,
      undefined,
      turnContextParams.dynamicContextLayers
    );
    finalPromptToSend = payload.optimizedPrompt;
    if (payload.systemInstruction) {
      systemInstruction = replaceStoryKeywords(payload.systemInstruction);
    }
  }

  const modelChain = getModelChainForTask('main', settings, customModelOverride);
  const keyRotator = createFallbackKeyRotator(settings, apiKey);
  let continuationText = '';
  let lastError: any = null;

  for (let i = 0; i < modelChain.length; i++) {
    const currentModel = modelChain[i];
    const keyInfo = keyRotator.getCurrentKey();
    if (!keyInfo) {
      break;
    }
    const { apiKey: keyToUse, apiKeyLabel: activeKeyLabel } = keyInfo;
    const ai = getAiClient(settings, keyToUse, 'main');
      const contents = [{ role: 'user', parts: [{ text: finalPromptToSend }] }];
      const continuationConfig = applyThinkingConfig(
        currentModel,
        systemInstruction ? { systemInstruction } : {},
        settings
      );
      const config = Object.keys(continuationConfig).length > 0 ? continuationConfig : undefined;
      const taskId = apiRunningService.start(currentModel, activeKeyLabel, purpose, finalPromptToSend);

      try {
        const result = await executeProtocolAwareStream({
          ai,
          modelName: currentModel,
          contents,
          config,
          settings,
          category: 'main',
          apiKeyOverride: keyToUse,
          signal,
          purpose,
          callerFile: 'services/storyStreamService.ts',
        });

        continuationText = '';
        for await (const chunk of result) {
          const chunkText = removeTuongThanTag(chunk.text || '');
          if (chunkText) {
            continuationText += chunkText;
            callbacks?.onChunk?.(chunkText);
          }
        }
        continuationText = removeTuongThanTag(continuationText);
        apiRunningService.stop(taskId, continuationText);
        keyRotator.onSuccess(keyToUse);
        return { text: continuationText };
      } catch (err: any) {
        lastError = err;
        apiRunningService.stop(taskId, `Lỗi: ${err?.message || err}`);
        console.warn(`[Story Continuation] Model ${currentModel} (${activeKeyLabel}) failed:`, err.message || err);
        if (err.message === "AbortError" || signal?.aborted) {
          throw err;
        }
        const is400 = isInvalidKeyError(err);
        const is429 = isRateLimitError(err);
        const { shouldStopChain } = await advanceModelAndKeyOnError({
          error: err,
          currentModel,
          nextModel: modelChain[i + 1],
          modelIndex: i,
          totalModels: modelChain.length,
          activeKey: keyToUse,
          keyRotator,
          is400,
          is429,
          signal,
          throttle429Ms: 2500,
          logPrefix: '[Story Continuation]'
        });
        if (shouldStopChain) {
          break;
        }
      }
  }

  fallbackEventService.stop();

  if (lastError && lastError.message !== "AbortError") {
    let promptAttemptsManual = 0;
    const isProxy = settings.apiKeySource === 'proxy';
    const failedSummary = buildFailedChainSummary(modelChain);

    while (promptAttemptsManual < 2) {
      promptAttemptsManual++;
      const availableList = (settings.availableModels && settings.availableModels.length > 0)
        ? settings.availableModels
        : ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-3.6-flash', 'gemini-3.5-flash'];
      const parsedErr = parseApiError(lastError, modelChain[modelChain.length - 1] || modelChain[0]);
      const selectedModel = await fallbackPromptService.requestModelSelection(parsedErr, availableList, failedSummary);
      if (!selectedModel) break;

      const manualApiKey = isProxy ? 'dummy-key' : (getCurrentlyUsedApiKeyByCategory('main') || '');
      const manualAi = getAiClient(settings, manualApiKey, 'main');
      const manualTaskId = apiRunningService.start(selectedModel, isProxy ? 'Proxy API' : 'Manual Selection', purpose, "Manual Retry");
      try {
        const retryCfg = applyThinkingConfig(selectedModel, systemInstruction ? { systemInstruction } : {}, settings);
        const result = await executeProtocolAwareStream({
          ai: manualAi,
          modelName: selectedModel,
          contents: [{ role: 'user', parts: [{ text: finalPromptToSend }] }],
          config: Object.keys(retryCfg).length > 0 ? retryCfg : undefined,
          settings,
          category: 'main',
          apiKeyOverride: manualApiKey,
          signal,
          purpose: `${purpose} (Manual Retry)`,
          callerFile: 'services/storyStreamService.ts',
        });
        continuationText = '';
        for await (const chunk of result) {
          const chunkText = removeTuongThanTag(chunk.text || '');
          if (chunkText) {
            continuationText += chunkText;
            callbacks?.onChunk?.(chunkText);
          }
        }
        continuationText = removeTuongThanTag(continuationText);
        apiRunningService.stop(manualTaskId, continuationText);
        return { text: continuationText };
      } catch (retryErr: any) {
        lastError = retryErr;
        apiRunningService.stop(manualTaskId, `Lỗi thử lại: ${retryErr?.message || retryErr}`);
      }
    }
  }

  if (lastError) {
    callbacks?.onError?.(lastError);
    throw lastError;
  }

  return { text: continuationText };
}

