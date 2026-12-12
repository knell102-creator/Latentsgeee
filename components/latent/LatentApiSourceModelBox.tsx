import React, { useState } from 'react';
import { RefreshCw, AlertTriangle, Server } from 'lucide-react';
import { ApiConfig } from '../../types';
import { ImagePromptThinkingControl } from '../ThinkingLevelControls';
import {
  LatentApiOverrideState,
  LatentApiSourceMode,
  LatentModelOption,
  ResolvedLatentApiConfig,
  fetchModelsForLatentSource,
  getLatentSourceLabel,
} from '../../utils/latentApiSourceUtils';

interface LatentApiSourceModelBoxProps {
  baseSettings: ApiConfig;
  overrideState: LatentApiOverrideState;
  resolvedApi: ResolvedLatentApiConfig;
  availableModels: LatentModelOption[];
  selectedModel: string;
  modelThinkingLevels: Record<string, string>;
  disabled?: boolean;
  onChangeOverrideState: (updater: (prev: LatentApiOverrideState) => LatentApiOverrideState) => void;
  onSelectModel: (modelId: string) => void;
  onChangeThinkingLevel: (modelId: string, level: string) => void;
  onLog: (message: string) => void;
  onError: (message: string) => void;
}

const SOURCE_TABS: { id: LatentApiSourceMode; label: string }[] = [
  { id: 'inherit', label: 'Theo Chính' },
  { id: 'user', label: 'Key Cá Nhân' },
  { id: 'system', label: 'Key Hệ Thống' },
  { id: 'proxy', label: 'Proxy API' },
];

export const LatentApiSourceModelBox: React.FC<LatentApiSourceModelBoxProps> = ({
  baseSettings,
  overrideState,
  resolvedApi,
  availableModels,
  selectedModel,
  modelThinkingLevels,
  disabled = false,
  onChangeOverrideState,
  onSelectModel,
  onChangeThinkingLevel,
  onLog,
  onError,
}) => {
  const [isFetchingModels, setIsFetchingModels] = useState<boolean>(false);
  const [fetchStatusNote, setFetchStatusNote] = useState<string>('');

  const handleSelectSourceMode = (mode: LatentApiSourceMode) => {
    setFetchStatusNote('');
    onError('');
    onChangeOverrideState((prev) => ({
      ...prev,
      sourceMode: mode,
    }));
  };

  const handleFetchModels = async () => {
    setIsFetchingModels(true);
    setFetchStatusNote('');
    onError('');

    try {
      const fetched = await fetchModelsForLatentSource(resolvedApi.effectiveSettings);
      if (!fetched || fetched.length === 0) {
        throw new Error('Không tìm thấy model khả dụng nào từ nguồn API đã chọn.');
      }

      const mode = overrideState.sourceMode;
      onChangeOverrideState((prev) => ({
        ...prev,
        cachedModelsBySource: {
          ...prev.cachedModelsBySource,
          [mode]: fetched,
        },
      }));

      if (!fetched.some((m) => m.id === selectedModel)) {
        onSelectModel(fetched[0].id);
      }

      const successNote = `Đã tải ${fetched.length} model khả dụng (${getLatentSourceLabel(resolvedApi.effectiveSource)}).`;
      setFetchStatusNote(successNote);
      onLog(`Đã tải ${fetched.length} model khả dụng cho tác vụ tạo prompt ảnh (${resolvedApi.sourceBadge}).`);
    } catch (err: any) {
      const msg = err?.message || 'Không thể tải danh sách model từ nguồn đã chọn.';
      onError(msg);
      onLog(`Lỗi tải DS model (${resolvedApi.sourceBadge}): ${msg}`);
    } finally {
      setIsFetchingModels(false);
    }
  };

  const mainSourceLabel = getLatentSourceLabel(baseSettings.apiKeySource || 'system');

  return (
    <div className="p-3 rounded-2xl bg-gray-900/50 border border-indigo-500/25 space-y-2.5">
      {/* Chọn nguồn API riêng cho phân tích & thẩm định prompt ảnh */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-[11px] font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
            <Server size={12} className="text-indigo-400" />
            Nguồn API Tạo Prompt & Cố Vấn
          </label>
          <span className="text-[10px] text-gray-400 truncate max-w-[55%]" title={resolvedApi.sourceBadge}>
            {resolvedApi.sourceBadge}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          {SOURCE_TABS.map((tab) => {
            const active = overrideState.sourceMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                disabled={disabled}
                onClick={() => handleSelectSourceMode(tab.id)}
                className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-indigo-600/35 border-indigo-400 text-white'
                    : 'bg-black/70 border-gray-800 text-gray-400 hover:text-gray-200 hover:border-gray-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {overrideState.sourceMode === 'inherit' && (
          <p className="text-[10px] text-gray-400">
            Đang dùng theo Thiết Lập API chính ({mainSourceLabel}).
          </p>
        )}

        {overrideState.sourceMode === 'system' && (
          <p className="text-[10px] text-gray-400">
            Sử dụng Key Hệ Thống mặc định cho thẩm định ảnh &amp; Cố Vấn Hỗ Trợ (không ảnh hưởng luồng truyện chính).
          </p>
        )}

        {overrideState.sourceMode === 'user' && (
          <div className="space-y-1 pt-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-semibold text-gray-300">
                API Key Cá Nhân (mỗi dòng 1 key)
              </span>
              <span
                className={`text-[10px] font-mono ${
                  resolvedApi.validUserKeys.length > 0 ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {resolvedApi.validUserKeys.length} key hợp lệ
              </span>
            </div>
            <textarea
              rows={2}
              value={overrideState.customUserKeysText}
              disabled={disabled}
              onChange={(e) =>
                onChangeOverrideState((prev) => ({
                  ...prev,
                  customUserKeysText: e.target.value,
                }))
              }
              placeholder={
                (baseSettings.userApiKeys || []).length > 0
                  ? 'Đang tự lấy key từ Thiết Lập API; nhập thêm key riêng tại đây nếu muốn (mỗi dòng 1 key AIza...)'
                  : 'Dán API Key Google AI Studio (AIza...) tại đây, mỗi dòng 1 key...'
              }
              className="w-full bg-black border border-gray-800 rounded-xl px-3 py-2 text-xs text-white font-mono focus:border-indigo-500 outline-none resize-y"
            />
          </div>
        )}

        {overrideState.sourceMode === 'proxy' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
            <input
              type="text"
              value={overrideState.customProxyUrl}
              disabled={disabled}
              onChange={(e) =>
                onChangeOverrideState((prev) => ({
                  ...prev,
                  customProxyUrl: e.target.value,
                }))
              }
              placeholder={
                baseSettings.proxyUrl
                  ? `Kế thừa: ${baseSettings.proxyUrl}`
                  : 'Proxy URL (VD: https://...)'
              }
              className="w-full bg-black border border-gray-800 rounded-xl px-3 py-1.5 text-xs text-white focus:border-indigo-500 outline-none"
            />
            <input
              type="password"
              value={overrideState.customProxyKey}
              disabled={disabled}
              onChange={(e) =>
                onChangeOverrideState((prev) => ({
                  ...prev,
                  customProxyKey: e.target.value,
                }))
              }
              placeholder={
                baseSettings.proxyKey ? '•••••••• (Kế thừa Proxy Key)' : 'Proxy Key (nếu cần)'
              }
              className="w-full bg-black border border-gray-800 rounded-xl px-3 py-1.5 text-xs text-white focus:border-indigo-500 outline-none"
            />
          </div>
        )}

        {!resolvedApi.hasValidCredentials && resolvedApi.credentialWarning && (
          <div className="flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-950/40 border border-amber-500/35 text-[11px] text-amber-200">
            <AlertTriangle size={13} className="text-amber-400 flex-shrink-0 mt-0.5" />
            <span>{resolvedApi.credentialWarning}</span>
          </div>
        )}
      </div>

      {/* Chọn Model Gemini & nút Tải DS Model */}
      <div className="space-y-1 pt-1 border-t border-gray-800/80">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-bold text-gray-300 uppercase tracking-wider">
            Model Gemini ({availableModels.length} model khả dụng)
          </label>
          <button
            type="button"
            onClick={handleFetchModels}
            disabled={disabled || isFetchingModels}
            className="px-2.5 py-1 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-500/35 text-[11px] font-semibold text-indigo-300 hover:text-indigo-200 flex items-center gap-1 disabled:opacity-50 cursor-pointer transition-colors"
          >
            <RefreshCw size={12} className={isFetchingModels ? 'animate-spin' : ''} />
            {isFetchingModels ? 'Đang tải...' : 'Tải DS Model'}
          </button>
        </div>

        <select
          value={selectedModel}
          disabled={disabled}
          onChange={(e) => onSelectModel(e.target.value)}
          className="w-full bg-black border border-gray-800 rounded-xl px-3.5 py-2.5 text-sm text-white focus:border-indigo-500 outline-none"
        >
          {availableModels.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name !== m.id ? `${m.name} (${m.id})` : m.id}
            </option>
          ))}
        </select>

        {fetchStatusNote ? (
          <p className="text-[10px] text-emerald-400">{fetchStatusNote}</p>
        ) : (
          <p className="text-[10px] text-gray-500">
            Tự động ghi nhớ nguồn API và model riêng cho từng chế độ, không ghi đè thiết lập truyện chính.
          </p>
        )}

        <ImagePromptThinkingControl
          modelId={selectedModel}
          modelThinkingLevels={modelThinkingLevels}
          onChange={onChangeThinkingLevel}
        />
      </div>
    </div>
  );
};
