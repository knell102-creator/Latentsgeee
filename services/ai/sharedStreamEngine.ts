import { getAiClient } from '../aiClient';
import { getApiSettings, getCurrentlyUsedApiKeyByCategory, rotationIndices } from '../apiService';
import { apiRunningService } from '../apiRunningService';
import { fallbackEventService } from '../fallbackEventService';
import { fallbackPromptService } from '../fallbackPromptService';
import { globalApiQueue } from './globalApiQueue';
import {
  TaskCategory,
  getModelChainForTask,
  setLastSuccessfulModel,
  createFallbackKeyRotator,
  isInvalidKeyError,
  isRateLimitError,
} from '../../utils/modelFallback';
import { parseApiError } from '../../utils/apiErrorParser';
import { sanitizeSearchConfig, isGoogleSearchSupported } from '../../utils/searchGuard';
import { applyThinkingConfig, applyImagePromptThinkingConfig } from '../../utils/thinkingLevelUtils';
import { advanceModelAndKeyOnError, buildFailedChainSummary } from '../../utils/standardFallbackHelper';
import { executeProtocolAwareStream, executeProtocolAwareUnary } from './apiProtocolRouter';
import type { ApiConfig } from '../../types';
import { apiKeyManager } from '../../utils/apiKeyManager';

export type SharedEngineCategory = TaskCategory | 'lite';

export interface SharedExecutionMetadata {
  apiKeyIndex: number;
  model: string;
  duration: string;
  purpose: string;
  sourceLabel: string;
}

export interface SharedStreamResult {
  fullText: string;
  modelUsed: string;
  apiKeyIndex: number;
  duration: string;
  sourceLabel: string;
}

export interface SharedEngineOptions {
  category?: SharedEngineCategory;
  overrideModel?: string;
  purpose: string;
  callerFile: string;
  prompt?: string;
  contents?: any;
  systemInstruction?: string;
  configOptions?: Record<string, any>;
  useGoogleSearch?: 'auto' | boolean;
  enableSearchFallbackToText?: boolean;
  priority?: number;
  signal?: AbortSignal;
  requireNonEmpty?: boolean;
  allowManualFallbackPrompt?: boolean;
  payloadPreview?: string;
  forceZeroBudgetDefault?: boolean;
  overrideThinkingLevel?: string;
  overrideSettings?: ApiConfig;
  onChunk?: (text: string) => void;
  onRawChunk?: (chunk: any) => void;
  onReset?: () => void;
  onSearchStripped?: (modelName: string) => void;
  onFallbackNotice?: (modelName: string, apiKeyLabel: string) => void;
  onMetadata?: (metadata: SharedExecutionMetadata) => void;
}

function normalizeCategory(category?: SharedEngineCategory): TaskCategory {
  if (!category || category === 'lite') {
    return category === 'lite' ? 'secondary' : 'main';
  }
  return category;
}

function resolveSourceLabel(apiKeySource: string | undefined): string {
  if (apiKeySource === 'system') return 'Key Hệ Thống';
  if (apiKeySource === 'proxy') return 'Proxy API';
  return 'Key Cá Nhân';
}

function resolvePrimaryApiKey(settings: any, category: TaskCategory, isOverridden = false): string {
  if (settings.apiKeySource === 'system') {
    return process.env.API_KEY || process.env.GEMINI_API_KEY || 'system-proxy-key';
  }
  if (settings.apiKeySource === 'proxy') {
    return settings.proxyKey || 'dummy-key';
  }
  if (isOverridden) {
    const validKeys = apiKeyManager.filterValidKeys(settings.userApiKeys || []);
    if (validKeys.length === 0) return '';
    const idxKey = category === 'secondary' ? 'combat' : category;
    const rotIdx = Math.max(0, rotationIndices[idxKey] ?? rotationIndices.main ?? 0);
    return validKeys[rotIdx % validKeys.length];
  }
  return getCurrentlyUsedApiKeyByCategory(category) || '';
}

function hasGoogleSearchTool(config: any): boolean {
  if (!config?.tools) return false;
  if (Array.isArray(config.tools)) {
    return config.tools.some((t: any) => Boolean(t?.googleSearch));
  }
  return Boolean(config.tools?.googleSearch);
}

function stripGoogleSearchTool(config: any): any {
  if (!config) return {};
  const cloned = { ...config };
  if (Array.isArray(cloned.tools)) {
    const filtered = cloned.tools.filter((t: any) => !t?.googleSearch);
    if (filtered.length > 0) {
      cloned.tools = filtered;
    } else {
      delete cloned.tools;
    }
  } else if (cloned.tools?.googleSearch) {
    delete cloned.tools;
  }
  return cloned;
}

function buildEffectiveConfig(
  modelName: string,
  settings: any,
  options: SharedEngineOptions,
  forceDisableSearch: boolean
): {
  finalConfig: any;
  isSearchRequested: boolean;
  isSearchActive: boolean;
} {
  const baseConfig: any = { ...(options.configOptions || {}) };

  if (options.systemInstruction && !baseConfig.systemInstruction) {
    baseConfig.systemInstruction = options.systemInstruction;
  } else if (baseConfig.systemInstruction === undefined && options.systemInstruction === undefined) {
    delete baseConfig.systemInstruction;
  }

  let isSearchRequested = hasGoogleSearchTool(baseConfig);

  if (forceDisableSearch || options.useGoogleSearch === false) {
    if (isSearchRequested) {
      Object.assign(baseConfig, stripGoogleSearchTool(baseConfig));
      delete baseConfig.tools;
    }
    if (forceDisableSearch) {
      isSearchRequested = false;
    }
  } else if (options.useGoogleSearch === 'auto') {
    if (isGoogleSearchSupported(modelName)) {
      isSearchRequested = true;
      if (!hasGoogleSearchTool(baseConfig)) {
        const existingTools = Array.isArray(baseConfig.tools) ? baseConfig.tools : [];
        baseConfig.tools = [...existingTools, { googleSearch: {} }];
      }
    } else {
      isSearchRequested = false;
    }
  } else if (options.useGoogleSearch === true) {
    isSearchRequested = true;
    if (!hasGoogleSearchTool(baseConfig)) {
      const existingTools = Array.isArray(baseConfig.tools) ? baseConfig.tools : [];
      baseConfig.tools = [...existingTools, { googleSearch: {} }];
    }
  }

  const withThinking =
    options.forceZeroBudgetDefault || options.overrideThinkingLevel !== undefined
      ? applyImagePromptThinkingConfig(
          modelName,
          baseConfig,
          settings,
          options.overrideThinkingLevel
        )
      : applyThinkingConfig(modelName, baseConfig, settings);
  const finalConfig =
    forceDisableSearch || options.useGoogleSearch === false
      ? stripGoogleSearchTool(withThinking)
      : sanitizeSearchConfig(modelName, withThinking);

  const isSearchActive = hasGoogleSearchTool(finalConfig);
  return { finalConfig, isSearchRequested, isSearchActive };
}

function getKeyPositionIndex(settings: any, currentApiKey: string, category: TaskCategory): number {
  const allUserKeys = (settings.userApiKeys || []).filter((k: string) => k && k.trim() !== '');
  const pos = allUserKeys.indexOf(currentApiKey);
  if (pos !== -1) return pos + 1;
  const fallbackIdx = rotationIndices[category === 'secondary' ? 'combat' : category] ?? rotationIndices.main ?? 0;
  return fallbackIdx + 1;
}

function buildRequestContents(options: SharedEngineOptions): any {
  if (options.contents !== undefined) return options.contents;
  return options.prompt ?? '';
}

function getPayloadLogPreview(options: SharedEngineOptions): string {
  if (options.payloadPreview) return options.payloadPreview;
  if (options.prompt) return options.prompt;
  try {
    return JSON.stringify(options.contents || '').slice(0, 300);
  } catch {
    return '';
  }
}

export async function executeSharedStream(options: SharedEngineOptions): Promise<SharedStreamResult> {
  const startTime = Date.now();
  const category = normalizeCategory(options.category);
  const isOverridden = Boolean(options.overrideSettings);
  const settings = options.overrideSettings || getApiSettings();
  const sourceLabel = resolveSourceLabel(settings.apiKeySource);
  const isProxy = settings.apiKeySource === 'proxy';
  const requireNonEmpty = options.requireNonEmpty !== false;
  const enableSearchFallbackToText = options.enableSearchFallbackToText !== false;
  const allowManualFallbackPrompt = options.allowManualFallbackPrompt !== false;
  const priority = options.priority ?? 0;

  const modelChain = getModelChainForTask(category, settings, options.overrideModel);
  if (!modelChain || modelChain.length === 0) {
    throw new Error('Không có model nào khả dụng trong chuỗi fallback.');
  }

  const primaryApiKey = resolvePrimaryApiKey(settings, category, isOverridden);
  if (settings.apiKeySource === 'user' && !primaryApiKey) {
    throw new Error('Chưa có API Key Cá Nhân hợp lệ.');
  }
  const keyRotator = createFallbackKeyRotator(settings, primaryApiKey);
  const requestContents = buildRequestContents(options);
  const payloadPreview = getPayloadLogPreview(options);

  let lastError: any = null;
  let attemptCount = 0;

  for (let i = 0; i < modelChain.length; i++) {
    const currentModel = modelChain[i];
    if (options.signal?.aborted) {
      throw new Error('Yêu cầu đã bị hủy bởi người dùng.');
    }

    const keyInfo = keyRotator.getCurrentKey();
    if (!keyInfo) {
      break;
    }
    const { apiKey: currentApiKey, apiKeyLabel } = keyInfo;
    let forceDisableSearch = false;
    let stopModelChain = false;

      // Stage 1 (có Search nếu bật/hỗ trợ) -> Stage 2 (tắt Search chạy thuần text nếu lỗi 400/429 Tool)
      for (let searchStage = 0; searchStage < 2; searchStage++) {
        if (options.signal?.aborted) {
          throw new Error('Yêu cầu đã bị hủy bởi người dùng.');
        }

        const { finalConfig, isSearchRequested, isSearchActive } = buildEffectiveConfig(
          currentModel,
          settings,
          options,
          forceDisableSearch
        );

        let currentTaskId = '';
        try {
          if (attemptCount > 0) {
            options.onReset?.();
            if (lastError) {
              options.onFallbackNotice?.(currentModel, apiKeyLabel);
            }
          }
          attemptCount++;

          if (isSearchRequested && !isSearchActive && searchStage === 0) {
            options.onSearchStripped?.(currentModel);
          }

          const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
          console.log(
            `[API CALL INFO] Nguồn: ${sourceLabel} | ${apiKeyLabel} : ${currentModel} : ${elapsedSec}s : ${options.purpose} (Search: ${isSearchActive}) : ${options.callerFile}`
          );

          currentTaskId = apiRunningService.start(currentModel, apiKeyLabel, options.purpose, payloadPreview);

          const ai = getAiClient(settings, currentApiKey, category);

          const resultStream = await globalApiQueue.enqueue(async () => {
            return await executeProtocolAwareStream({
              ai,
              modelName: currentModel,
              contents: requestContents,
              config: finalConfig,
              settings,
              category,
              apiKeyOverride: currentApiKey,
              signal: options.signal,
              purpose: options.purpose,
              callerFile: options.callerFile || 'services/ai/sharedStreamEngine.ts',
            });
          }, priority);

          let fullText = '';
          for await (const chunk of resultStream) {
            if (options.signal?.aborted) {
              throw new Error('Yêu cầu đã bị hủy bởi người dùng.');
            }
            options.onRawChunk?.(chunk);
            const chunkText = chunk?.text || '';
            if (chunkText) {
              fullText += chunkText;
              options.onChunk?.(chunkText);
            }
          }

          const maybeResponse = (resultStream as any)?.response;
          if (maybeResponse && options.onRawChunk) {
            options.onRawChunk({ __streamEndResponse: maybeResponse });
          }

          if (requireNonEmpty && (!fullText || fullText.trim() === '')) {
            throw new Error(`Model ${currentModel} trả về phản hồi rỗng sau khi hoàn tất stream.`);
          }

          apiRunningService.stop(currentTaskId, fullText);
          currentTaskId = '';
          fallbackEventService.stop();
          setLastSuccessfulModel(category, currentModel);
          keyRotator.onSuccess(currentApiKey);

          const duration = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
          const apiKeyIndex = getKeyPositionIndex(settings, currentApiKey, category);

          options.onMetadata?.({
            apiKeyIndex,
            model: currentModel,
            duration,
            purpose: options.purpose,
            sourceLabel,
          });

          return {
            fullText,
            modelUsed: currentModel,
            apiKeyIndex,
            duration,
            sourceLabel,
          };
        } catch (error: any) {
          if (currentTaskId) {
            apiRunningService.stop(currentTaskId, `Lỗi: ${error?.message || error}`);
            currentTaskId = '';
          }

          const errMsg = error?.message || String(error);
          if (options.signal?.aborted || errMsg.includes('hủy bởi người dùng')) {
            fallbackEventService.stop();
            throw error;
          }

          lastError = error;
          const is400 = isInvalidKeyError(error);
          const is429 = isRateLimitError(error);

          // Stage 2: nếu đang bật Search và gặp lỗi Tool/Quota (không phải invalid key), thử tắt Search chạy thuần text
          const isApiKeyInvalidText =
            errMsg.includes('API_KEY_INVALID') || errMsg.includes('API key not valid');
          if (
            enableSearchFallbackToText &&
            searchStage === 0 &&
            isSearchActive &&
            !isApiKeyInvalidText &&
            (is429 || is400 || errMsg.toLowerCase().includes('search') || errMsg.toLowerCase().includes('tool'))
          ) {
            console.warn(
              `[SharedStreamEngine] Lỗi trên ${currentModel} khi bật Search. Chuyển Stage 2 (tắt Search, thuần văn bản)...`
            );
            forceDisableSearch = true;
            options.onSearchStripped?.(currentModel);
            continue;
          }

          console.warn(
            `[SharedStreamEngine] Model ${currentModel} (${apiKeyLabel}, Search: ${isSearchActive}) thất bại:`,
            errMsg
          );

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
            signal: options.signal,
            onResetStream: options.onReset,
            throttle429Ms: 2500,
            logPrefix: '[SharedStreamEngine]'
          });
          if (shouldStopChain) {
            stopModelChain = true;
          }
          break; // thoát searchStage để chuyển sang model & key kế tiếp (hoặc dừng nếu hết key)
        }
      }

      if (stopModelChain) {
        break;
      }
  }

  fallbackEventService.stop();

  if (lastError && allowManualFallbackPrompt && !options.signal?.aborted) {
    console.error('[SharedStreamEngine] Toàn bộ model và key trong fallback chain đều thất bại.', lastError);

    let promptAttempts = 0;
    while (promptAttempts < 2) {
      promptAttempts++;
      const availableList =
        settings.availableModels && settings.availableModels.length > 0
          ? settings.availableModels
          : ['gemini-flash-latest', 'gemini-flash-lite-latest'];

      const parsedErr = parseApiError(
        lastError,
        modelChain[modelChain.length - 1] || 'gemini-flash-latest'
      );
      const selectedModel = await fallbackPromptService.requestModelSelection(
        parsedErr,
        availableList,
        buildFailedChainSummary(modelChain)
      );
      if (!selectedModel) break;

      console.log(`[SharedStreamEngine] Người dùng chọn model chạy lại: ${selectedModel}`);
      options.onReset?.();

      const manualApiKey = resolvePrimaryApiKey(settings, category, isOverridden);
      const manualAi = getAiClient(settings, manualApiKey, category);
      const manualLabel = isProxy
        ? 'Proxy API'
        : settings.apiKeySource === 'system'
          ? 'Key Hệ Thống'
          : 'Manual Selection';
      const manualTaskId = apiRunningService.start(
        selectedModel,
        manualLabel,
        options.purpose,
        payloadPreview || 'Manual Retry'
      );

      try {
        const { finalConfig } = buildEffectiveConfig(selectedModel, settings, options, true);
        const resultStream = await globalApiQueue.enqueue(async () => {
          return await executeProtocolAwareStream({
            ai: manualAi,
            modelName: selectedModel,
            contents: requestContents,
            config: finalConfig,
            settings,
            category,
            apiKeyOverride: manualApiKey,
            signal: options.signal,
            purpose: `${options.purpose} (Manual Retry)`,
            callerFile: options.callerFile || 'services/ai/sharedStreamEngine.ts',
          });
        }, priority);

        let fullText = '';
        for await (const chunk of resultStream) {
          if (options.signal?.aborted) {
            throw new Error('Yêu cầu đã bị hủy bởi người dùng.');
          }
          options.onRawChunk?.(chunk);
          const chunkText = chunk?.text || '';
          if (chunkText) {
            fullText += chunkText;
            options.onChunk?.(chunkText);
          }
        }

        if (requireNonEmpty && (!fullText || fullText.trim() === '')) {
          throw new Error(`Model ${selectedModel} trả về phản hồi rỗng.`);
        }

        apiRunningService.stop(manualTaskId, fullText);
        const duration = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
        const apiKeyIndex = getKeyPositionIndex(settings, manualApiKey, category);

        options.onMetadata?.({
          apiKeyIndex,
          model: selectedModel,
          duration,
          purpose: options.purpose,
          sourceLabel,
        });

        return {
          fullText,
          modelUsed: selectedModel,
          apiKeyIndex,
          duration,
          sourceLabel,
        };
      } catch (retryErr: any) {
        lastError = retryErr;
        apiRunningService.stop(manualTaskId, `Lỗi thử lại: ${retryErr?.message || retryErr}`);
      }
    }
  }

  throw lastError || new Error('Tất cả model fallback đều thất bại.');
}

export async function executeSharedUnary(options: SharedEngineOptions): Promise<SharedStreamResult> {
  const startTime = Date.now();
  const category = normalizeCategory(options.category);
  const isOverridden = Boolean(options.overrideSettings);
  const settings = options.overrideSettings || getApiSettings();
  const sourceLabel = resolveSourceLabel(settings.apiKeySource);
  const isProxy = settings.apiKeySource === 'proxy';
  const requireNonEmpty = options.requireNonEmpty !== false;
  const enableSearchFallbackToText = options.enableSearchFallbackToText !== false;
  const allowManualFallbackPrompt = options.allowManualFallbackPrompt !== false;
  const priority = options.priority ?? 1;

  const modelChain = getModelChainForTask(category, settings, options.overrideModel);
  if (!modelChain || modelChain.length === 0) {
    throw new Error('Không có model nào khả dụng trong chuỗi fallback.');
  }

  const primaryApiKey = resolvePrimaryApiKey(settings, category, isOverridden);
  if (settings.apiKeySource === 'user' && !primaryApiKey) {
    throw new Error('Chưa có API Key Cá Nhân hợp lệ.');
  }
  const keyRotator = createFallbackKeyRotator(settings, primaryApiKey);
  const requestContents = buildRequestContents(options);
  const payloadPreview = getPayloadLogPreview(options);

  let lastError: any = null;

  for (let i = 0; i < modelChain.length; i++) {
    const currentModel = modelChain[i];
    if (options.signal?.aborted) {
      throw new Error('Yêu cầu đã bị hủy bởi người dùng.');
    }

    const keyInfo = keyRotator.getCurrentKey();
    if (!keyInfo) break;
    const { apiKey: currentApiKey, apiKeyLabel } = keyInfo;
    let forceDisableSearch = false;
    let stopModelChain = false;

      for (let searchStage = 0; searchStage < 2; searchStage++) {
        const { finalConfig, isSearchActive } = buildEffectiveConfig(
          currentModel,
          settings,
          options,
          forceDisableSearch
        );

        let currentTaskId = '';
        try {
          const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
          console.log(
            `[API CALL INFO] Nguồn: ${sourceLabel} | ${apiKeyLabel} : ${currentModel} : ${elapsedSec}s : ${options.purpose} : ${options.callerFile}`
          );

          currentTaskId = apiRunningService.start(currentModel, apiKeyLabel, options.purpose, payloadPreview);

          const ai = getAiClient(settings, currentApiKey, category);
          const response = await globalApiQueue.enqueue(async () => {
            return await executeProtocolAwareUnary({
              ai,
              modelName: currentModel,
              contents: requestContents,
              config: finalConfig,
              settings,
              category,
              apiKeyOverride: currentApiKey,
              signal: options.signal,
              purpose: options.purpose,
              callerFile: options.callerFile || 'services/ai/sharedStreamEngine.ts',
            });
          }, priority);

          const fullText = response?.text || '';
          if (requireNonEmpty && (!fullText || fullText.trim() === '')) {
            throw new Error(`Model ${currentModel} trả về phản hồi rỗng.`);
          }

          apiRunningService.stop(currentTaskId, fullText);
          currentTaskId = '';
          fallbackEventService.stop();
          setLastSuccessfulModel(category, currentModel);
          keyRotator.onSuccess(currentApiKey);

          const duration = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
          const apiKeyIndex = getKeyPositionIndex(settings, currentApiKey, category);

          options.onMetadata?.({
            apiKeyIndex,
            model: currentModel,
            duration,
            purpose: options.purpose,
            sourceLabel,
          });

          return {
            fullText,
            modelUsed: currentModel,
            apiKeyIndex,
            duration,
            sourceLabel,
          };
        } catch (error: any) {
          if (currentTaskId) {
            apiRunningService.stop(currentTaskId, `Lỗi: ${error?.message || error}`);
            currentTaskId = '';
          }

          const errMsg = error?.message || String(error);
          lastError = error;
          const is400 = isInvalidKeyError(error);
          const is429 = isRateLimitError(error);

          const isApiKeyInvalidText =
            errMsg.includes('API_KEY_INVALID') || errMsg.includes('API key not valid');
          if (
            enableSearchFallbackToText &&
            searchStage === 0 &&
            isSearchActive &&
            !isApiKeyInvalidText &&
            (is429 || is400 || errMsg.toLowerCase().includes('search') || errMsg.toLowerCase().includes('tool'))
          ) {
            forceDisableSearch = true;
            continue;
          }

          console.warn(
            `[SharedStreamEngine.Unary] Model ${currentModel} (${apiKeyLabel}) thất bại:`,
            errMsg
          );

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
            signal: options.signal,
            throttle429Ms: 2500,
            logPrefix: '[SharedStreamEngine.Unary]'
          });
          if (shouldStopChain) {
            stopModelChain = true;
          }
          break;
        }
      }

      if (stopModelChain) {
        break;
      }
  }

  fallbackEventService.stop();

  if (lastError && allowManualFallbackPrompt && !options.signal?.aborted) {
    let promptAttempts = 0;
    while (promptAttempts < 2) {
      promptAttempts++;
      const availableList =
        settings.availableModels && settings.availableModels.length > 0
          ? settings.availableModels
          : ['gemini-flash-latest', 'gemini-flash-lite-latest'];
      const parsedErr = parseApiError(
        lastError,
        modelChain[modelChain.length - 1] || 'gemini-flash-latest'
      );
      const selectedModel = await fallbackPromptService.requestModelSelection(
        parsedErr,
        availableList,
        buildFailedChainSummary(modelChain)
      );
      if (!selectedModel) break;

      const manualApiKey = resolvePrimaryApiKey(settings, category, isOverridden);
      const manualAi = getAiClient(settings, manualApiKey, category);
      const manualLabel = isProxy
        ? 'Proxy API'
        : settings.apiKeySource === 'system'
          ? 'Key Hệ Thống'
          : 'Manual Selection';
      const manualTaskId = apiRunningService.start(
        selectedModel,
        manualLabel,
        options.purpose,
        payloadPreview || 'Manual Retry'
      );

      try {
        const { finalConfig } = buildEffectiveConfig(selectedModel, settings, options, true);
        const response = await globalApiQueue.enqueue(async () => {
          return await executeProtocolAwareUnary({
            ai: manualAi,
            modelName: selectedModel,
            contents: requestContents,
            config: finalConfig,
            settings,
            category,
            apiKeyOverride: manualApiKey,
            signal: options.signal,
            purpose: `${options.purpose} (Manual Retry)`,
            callerFile: options.callerFile || 'services/ai/sharedStreamEngine.ts',
          });
        }, priority);

        const fullText = response?.text || '';
        if (requireNonEmpty && (!fullText || fullText.trim() === '')) {
          throw new Error(`Model ${selectedModel} trả về phản hồi rỗng.`);
        }

        apiRunningService.stop(manualTaskId, fullText);
        const duration = ((Date.now() - startTime) / 1000).toFixed(1) + 's';
        const apiKeyIndex = getKeyPositionIndex(settings, manualApiKey, category);

        options.onMetadata?.({
          apiKeyIndex,
          model: selectedModel,
          duration,
          purpose: options.purpose,
          sourceLabel,
        });

        return {
          fullText,
          modelUsed: selectedModel,
          apiKeyIndex,
          duration,
          sourceLabel,
        };
      } catch (retryErr: any) {
        lastError = retryErr;
        apiRunningService.stop(manualTaskId, `Lỗi thử lại: ${retryErr?.message || retryErr}`);
      }
    }
  }

  throw lastError || new Error('Tất cả model fallback đều thất bại.');
}
