import { AVAILABLE_MODELS, DEFAULT_MODEL_ID } from '../constants';
import { ApiConfig, ApiKeySource } from '../types';
import { apiKeyManager } from './apiKeyManager';
import { fetchAvailableModels } from '../services/modelFetchService';
import { sortModelObjects } from './modelSorter';
import { getLastSuccessfulModel } from './modelFallback';

export type LatentApiSourceMode = 'inherit' | ApiKeySource;

export interface LatentModelOption {
  id: string;
  name: string;
}

export interface LatentApiOverrideState {
  sourceMode: LatentApiSourceMode;
  customUserKeysText: string;
  customProxyUrl: string;
  customProxyKey: string;
  selectedModelBySource: Record<string, string>;
  cachedModelsBySource: Record<string, LatentModelOption[]>;
}

export interface ResolvedLatentApiConfig {
  sourceMode: LatentApiSourceMode;
  effectiveSource: ApiKeySource;
  effectiveSettings: ApiConfig;
  sourceBadge: string;
  hasValidCredentials: boolean;
  credentialWarning: string;
  isOverridden: boolean;
  validUserKeys: string[];
}

export const LATENT_API_OVERRIDE_STORAGE_KEY = 'LATENT_MOE_API_OVERRIDE_V1';
const CACHED_MODELS_STORAGE_KEY = 'daoDoAi_cachedAvailableModels';
const LAST_USED_GEMINI_MODEL_KEY = 'LATENT_MOE_LAST_GEMINI_MODEL';

const DEFAULT_OVERRIDE_STATE: LatentApiOverrideState = {
  sourceMode: 'inherit',
  customUserKeysText: '',
  customProxyUrl: '',
  customProxyKey: '',
  selectedModelBySource: {},
  cachedModelsBySource: {},
};

export function parseCustomUserApiKeys(rawText?: string): string[] {
  if (!rawText) return [];
  return Array.from(
    new Set(
      rawText
        .split(/[\n,;]+/)
        .map((k) => k.trim())
        .filter((k) => k.length > 0)
    )
  );
}

export function loadLatentApiOverrideState(): LatentApiOverrideState {
  try {
    const raw = localStorage.getItem(LATENT_API_OVERRIDE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OVERRIDE_STATE };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_OVERRIDE_STATE };

    const validModes: LatentApiSourceMode[] = ['inherit', 'system', 'user', 'proxy'];
    const sourceMode: LatentApiSourceMode = validModes.includes(parsed.sourceMode)
      ? parsed.sourceMode
      : 'inherit';

    return {
      sourceMode,
      customUserKeysText: typeof parsed.customUserKeysText === 'string' ? parsed.customUserKeysText : '',
      customProxyUrl: typeof parsed.customProxyUrl === 'string' ? parsed.customProxyUrl : '',
      customProxyKey: typeof parsed.customProxyKey === 'string' ? parsed.customProxyKey : '',
      selectedModelBySource:
        parsed.selectedModelBySource && typeof parsed.selectedModelBySource === 'object'
          ? parsed.selectedModelBySource
          : {},
      cachedModelsBySource:
        parsed.cachedModelsBySource && typeof parsed.cachedModelsBySource === 'object'
          ? parsed.cachedModelsBySource
          : {},
    };
  } catch {
    return { ...DEFAULT_OVERRIDE_STATE };
  }
}

export function saveLatentApiOverrideState(state: LatentApiOverrideState): void {
  try {
    localStorage.setItem(LATENT_API_OVERRIDE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }
}

export function getLatentSourceLabel(source: ApiKeySource): string {
  if (source === 'proxy') return 'Proxy API';
  if (source === 'user') return 'Key Cá Nhân';
  return 'Key Hệ Thống';
}

export function getAvailableModelsForLatentSource(
  baseSettings: ApiConfig,
  overrideState: LatentApiOverrideState
): LatentModelOption[] {
  const mode = overrideState.sourceMode;
  const cachedForMode = overrideState.cachedModelsBySource?.[mode];
  if (Array.isArray(cachedForMode) && cachedForMode.length > 0) {
    return sortModelObjects(cachedForMode);
  }

  if (mode === 'inherit') {
    try {
      const mainCachedRaw = localStorage.getItem(CACHED_MODELS_STORAGE_KEY);
      if (mainCachedRaw) {
        const parsed = JSON.parse(mainCachedRaw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return sortModelObjects(parsed);
        }
      }
    } catch {
      // Ignore parse errors
    }

    if (baseSettings.availableModels && baseSettings.availableModels.length > 0) {
      const nameMap = new Map(AVAILABLE_MODELS.map((m) => [m.id, m.name]));
      return sortModelObjects(
        baseSettings.availableModels.map((id) => ({
          id,
          name: nameMap.get(id) || id,
        }))
      );
    }
  }

  return sortModelObjects(AVAILABLE_MODELS);
}

export function resolveInitialModelForLatentSource(
  baseSettings: ApiConfig,
  overrideState: LatentApiOverrideState,
  modelsList: LatentModelOption[]
): string {
  const mode = overrideState.sourceMode;
  const savedForMode = overrideState.selectedModelBySource?.[mode]?.trim();
  if (savedForMode && modelsList.some((m) => m.id === savedForMode)) {
    return savedForMode;
  }

  if (mode === 'inherit') {
    const legacyLast = localStorage.getItem(LAST_USED_GEMINI_MODEL_KEY)?.trim();
    if (legacyLast && modelsList.some((m) => m.id === legacyLast)) {
      return legacyLast;
    }
    const lastMain = getLastSuccessfulModel('main')?.trim();
    if (lastMain && modelsList.some((m) => m.id === lastMain)) {
      return lastMain;
    }
    if (baseSettings.model && modelsList.some((m) => m.id === baseSettings.model)) {
      return baseSettings.model;
    }
  }

  return modelsList.length > 0 ? modelsList[0].id : baseSettings.model || DEFAULT_MODEL_ID;
}

export function resolveLatentEffectiveConfig(
  baseSettings: ApiConfig,
  overrideState: LatentApiOverrideState
): ResolvedLatentApiConfig {
  const mode = overrideState.sourceMode;
  const baseEffectiveSource: ApiKeySource = baseSettings.apiKeySource || 'system';
  const effectiveSource: ApiKeySource = mode === 'inherit' ? baseEffectiveSource : mode;
  const isOverridden = mode !== 'inherit';

  const customKeys = parseCustomUserApiKeys(overrideState.customUserKeysText);
  const baseUserKeys = (baseSettings.userApiKeys || []).map((k) => k.trim()).filter(Boolean);
  const mergedUserKeys =
    mode === 'user'
      ? Array.from(new Set([...customKeys, ...baseUserKeys]))
      : baseUserKeys;
  const validUserKeys = apiKeyManager.filterValidKeys(mergedUserKeys);

  const effectiveProxyUrl =
    mode === 'proxy' && overrideState.customProxyUrl.trim()
      ? overrideState.customProxyUrl.trim()
      : (baseSettings.proxyUrl || '').trim();
  const effectiveProxyKey =
    mode === 'proxy' && overrideState.customProxyUrl.trim()
      ? overrideState.customProxyKey.trim()
      : mode === 'proxy' && overrideState.customProxyKey.trim()
        ? overrideState.customProxyKey.trim()
        : (baseSettings.proxyKey || '').trim();

  const modelsForMode = getAvailableModelsForLatentSource(baseSettings, overrideState);
  const availableModelIds = modelsForMode.map((m) => m.id);
  const selectedModel = resolveInitialModelForLatentSource(baseSettings, overrideState, modelsForMode);

  const effectiveSettings: ApiConfig = isOverridden
    ? {
        ...baseSettings,
        apiKeySource: effectiveSource,
        userApiKeys: mergedUserKeys,
        proxyUrl: effectiveSource === 'proxy' ? effectiveProxyUrl : undefined,
        proxyKey: effectiveSource === 'proxy' ? effectiveProxyKey : undefined,
        availableModels: availableModelIds,
        model: selectedModel || baseSettings.model,
      }
    : baseSettings;

  let hasValidCredentials = true;
  let credentialWarning = '';
  if (effectiveSource === 'user' && validUserKeys.length === 0) {
    hasValidCredentials = false;
    credentialWarning = 'Chưa có API Key Cá Nhân hợp lệ. Vui lòng nhập key ở ô bên dưới hoặc trong Thiết Lập API.';
  } else if (effectiveSource === 'proxy' && !effectiveProxyUrl) {
    hasValidCredentials = false;
    credentialWarning = 'Chưa có Proxy URL hợp lệ. Vui lòng nhập Proxy URL bên dưới hoặc trong Thiết Lập API.';
  }

  let sourceDetail = '';
  if (effectiveSource === 'proxy') {
    sourceDetail = `Proxy (${effectiveProxyUrl || 'chưa đặt URL'})`;
  } else if (effectiveSource === 'user') {
    sourceDetail = `Key Cá Nhân (${validUserKeys.length} key)`;
  } else {
    sourceDetail = 'Key Hệ Thống';
  }

  const sourceBadge = isOverridden ? `Nguồn riêng: ${sourceDetail}` : sourceDetail;

  return {
    sourceMode: mode,
    effectiveSource,
    effectiveSettings,
    sourceBadge,
    hasValidCredentials,
    credentialWarning,
    isOverridden,
    validUserKeys,
  };
}

export async function fetchModelsForLatentSource(
  effectiveSettings: ApiConfig
): Promise<LatentModelOption[]> {
  const source = effectiveSettings.apiKeySource || 'system';
  let fetched: LatentModelOption[] = [];

  if (source === 'proxy') {
    if (!effectiveSettings.proxyUrl || !effectiveSettings.proxyUrl.trim()) {
      throw new Error('Chưa cấu hình Proxy URL để tải danh sách model.');
    }
    fetched = await fetchAvailableModels(
      undefined,
      effectiveSettings.proxyUrl,
      effectiveSettings.proxyKey,
      effectiveSettings,
      true
    );
  } else if (source === 'user') {
    const validKeys = apiKeyManager.filterValidKeys(effectiveSettings.userApiKeys || []);
    if (validKeys.length === 0) {
      throw new Error('Chưa có API Key Cá Nhân hợp lệ để tải danh sách model.');
    }
    fetched = await fetchAvailableModels(validKeys[0], undefined, undefined, effectiveSettings, true);
  } else {
    fetched = await fetchAvailableModels(
      'system-proxy-key',
      undefined,
      undefined,
      effectiveSettings,
      true
    );
  }

  return sortModelObjects(fetched);
}
