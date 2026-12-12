import { AVAILABLE_MODELS, EXCLUDED_MODELS } from '../constants';
import { ApiConfig } from '../types';
import { getApiSettings, getCurrentlyUsedApiKey } from './apiService';
import { serverListModels } from './ai/serverApiTransport';
import { fetchProxyModelsListByProtocol } from './ai/apiProtocolRouter';
import { apiKeyManager } from '../utils/apiKeyManager';

export const isStorytellingModel = (id: string, supportedGenerationMethods?: string[]): boolean => {
  if (!id) return false;
  const lowerId = id.toLowerCase();

  const cleanId = id.startsWith('models/') ? id.replace('models/', '') : id;
  if (EXCLUDED_MODELS.includes(cleanId) || EXCLUDED_MODELS.some(m => m.toLowerCase() === cleanId.toLowerCase())) {
    return false;
  }

  // Chặn tuyệt đối các model 1.5 và 2.0 theo quy định hệ thống
  if (lowerId.includes('1.5') || lowerId.includes('2.0')) {
    return false;
  }

  const excludedKeywords = [
    'embedding',
    'embed',
    'imagen',
    'image-',
    '-image',
    'dall-e',
    'whisper',
    'tts',
    'speech',
    'audio',
    'aqa',
    'bge-',
    'gecko',
    'veo-',
    'lyria-',
    'robotics',
    'computer-use',
    'live-translate',
    'flash-live'
  ];

  if (excludedKeywords.some(keyword => lowerId.includes(keyword))) {
    return false;
  }

  return true;
};

export const fetchAvailableModels = async (overrideApiKey?: string, proxyUrl?: string, proxyKey?: string, overrideSettings?: ApiConfig, throwOnError: boolean = false): Promise<{id: string, name: string}[]> => {
  const startTime = Date.now();
  try {
    const settings = overrideSettings || getApiSettings();
    const effectiveProxyUrl = proxyUrl || (settings.apiKeySource === 'proxy' ? settings.proxyUrl : undefined);
    const effectiveProxyKey = proxyKey || (settings.apiKeySource === 'proxy' ? settings.proxyKey : undefined);
    
    // Custom Third-Party Proxy (thử /v1/models hoặc /v1beta/models theo apiProtocolMode)
    if (effectiveProxyUrl) {
      let rawList: any[] = [];
      try {
        rawList = await fetchProxyModelsListByProtocol(effectiveProxyUrl, effectiveProxyKey, settings.apiProtocolMode);
      } catch {
        const res = await serverListModels({
          proxyUrl: effectiveProxyUrl,
          proxyKey: effectiveProxyKey,
        });
        rawList = res.models || [];
      }

      const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
      console.log(`api key #proxy : proxy-model-list (${settings.apiProtocolMode || 'auto'}) : ${durationSec}s : Tải danh sách model qua Proxy : modelFetchService.ts`);

      const filteredList = (rawList || [])
        .filter(m => isStorytellingModel(m.id, m.supportedGenerationMethods))
        .map(m => ({ id: m.id, name: m.displayName || m.name || m.id }));

      // Merge with AVAILABLE_MODELS to guarantee preview/pro models are never missing
      const mergedMap = new Map<string, string>();
      AVAILABLE_MODELS.forEach(m => mergedMap.set(m.id, m.name));
      filteredList.forEach(m => mergedMap.set(m.id, m.name));

      const result = Array.from(mergedMap.entries()).map(([id, name]) => ({ id, name }));
      return result.length > 0 ? result : AVAILABLE_MODELS;
    }

    // System API Key (server secret) or Personal API Key (qua máy chủ Express)
    let apiKey = overrideApiKey;
    if (!apiKey) {
      if (settings.apiKeySource === 'system') {
        apiKey = 'system-proxy-key';
      } else if (settings.apiKeySource === 'user') {
        const validKeys = apiKeyManager.filterValidKeys(settings.userApiKeys || []);
        apiKey = validKeys[0] || '';
      } else {
        apiKey = getCurrentlyUsedApiKey() || '';
      }
    }
    if (!apiKey && settings.apiKeySource === 'user') throw new Error("API key is missing.");

    let listedModels: { id: string; name: string; displayName?: string; supportedGenerationMethods?: string[] }[] = [];
    try {
      const res = await serverListModels({ apiKey: apiKey || 'system-proxy-key' });
      listedModels = res.models || [];
    } catch (listErr: any) {
      const errMsg = listErr?.message || String(listErr || '');
      const isInvalidKeyErr =
        listErr?.status === 400 ||
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('API key not valid');
      if (isInvalidKeyErr && settings.apiKeySource === 'user' && apiKey && apiKey !== 'system-proxy-key' && apiKey !== 'dummy-key') {
        apiKeyManager.markAsInvalid(apiKey);
      }
      throw listErr;
    }

    const fetchedModels: {id: string, name: string}[] = [];
    for (const model of listedModels) {
      if (model.id) {
        if (isStorytellingModel(model.id, model.supportedGenerationMethods)) {
          fetchedModels.push({ id: model.id, name: model.displayName || model.id });
        }
      }
    }

    // Merge fetched models with AVAILABLE_MODELS to guarantee all preview & pro models (like gemini-3-flash-preview, gemini-3.1-pro-preview) are always present
    const mergedMap = new Map<string, string>();
    AVAILABLE_MODELS.forEach(m => mergedMap.set(m.id, m.name));
    fetchedModels.forEach(m => mergedMap.set(m.id, m.name));

    const finalModels = Array.from(mergedMap.entries()).map(([id, name]) => ({ id, name }));

    const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`api key #${settings.apiKeySource} : gemini-models-list : ${durationSec}s : Tải danh sách model từ Google AI Studio : modelFetchService.ts`);

    return finalModels.length > 0 ? finalModels : AVAILABLE_MODELS;
  } catch (error: any) {
    const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
    console.warn(`api key error : models-list-fail : ${durationSec}s : Lỗi tải danh sách model: ${error?.message || error} : modelFetchService.ts`);
    if (throwOnError) {
      throw error;
    }
    // Fallback to AVAILABLE_MODELS on error so user always has full model list available
    return AVAILABLE_MODELS;
  }
};
