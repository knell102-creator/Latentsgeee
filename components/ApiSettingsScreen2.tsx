import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, Search, CheckCircle2, XCircle, ShieldCheck, Square } from 'lucide-react';
import Button from './ui/Button';
import { GuideMarker } from './guide/GuideSystem';
import { VIETNAMESE } from '../constants';
import { ApiConfig } from '../types';
import {
  UserApiKeyCheckResult,
  checkSingleUserApiKey,
  checkAllUserApiKeysSequentially,
} from '../services/userApiKeyCheckService';

interface UserApiKeysSectionProps {
  userApiKeys: string[];
  isGuideOverlayActive: boolean;
  activeGuideId: string | null;
  setActiveGuideId: (id: string | null) => void;
  importFileRef: React.RefObject<HTMLInputElement | null>;
  onImportFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onExportKeys: () => void;
  onUserApiKeyChange: (index: number, value: string) => void;
  onAddApiKey: () => void;
  onRemoveApiKey: (index: number) => void;
  onCheckKeyAuthorizedModels: (key: string, index: number) => void;
  isCheckingKeyModels: boolean;
  checkingKeyIndex: number | null;
  getProspectiveSettings: (overrideSource?: string) => ApiConfig;
  error: string;
}

export const UserApiKeysSection: React.FC<UserApiKeysSectionProps> = ({
  userApiKeys,
  isGuideOverlayActive,
  activeGuideId,
  setActiveGuideId,
  importFileRef,
  onImportFileChange,
  onExportKeys,
  onUserApiKeyChange,
  onAddApiKey,
  onRemoveApiKey,
  onCheckKeyAuthorizedModels,
  isCheckingKeyModels,
  checkingKeyIndex,
  getProspectiveSettings,
  error,
}) => {
  const [keyCheckResults, setKeyCheckResults] = useState<Record<string, UserApiKeyCheckResult>>({});
  const [isCheckingAll, setIsCheckingAll] = useState(false);
  const [activeCheckIndex, setActiveCheckIndex] = useState<number | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number }>({
    done: 0,
    total: 0,
  });

  const batchAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      batchAbortRef.current?.abort();
    };
  }, []);

  const nonEmptyEntries = userApiKeys
    .map((k, idx) => ({ key: k.trim(), idx }))
    .filter((item) => item.key !== '');

  const validCount = nonEmptyEntries.filter(
    (item) => keyCheckResults[item.key]?.status === 'valid'
  ).length;
  const errorCount = nonEmptyEntries.filter(
    (item) => keyCheckResults[item.key]?.status === 'error'
  ).length;

  const handleCheckSingleKey = async (rawKey: string, index: number) => {
    const trimmed = rawKey.trim();
    if (!trimmed || isCheckingAll) return;

    setActiveCheckIndex(index);
    setKeyCheckResults((prev) => ({
      ...prev,
      [trimmed]: { key: trimmed, status: 'checking' },
    }));

    try {
      const result = await checkSingleUserApiKey({
        apiKey: trimmed,
        keyIndex: index,
        settings: getProspectiveSettings('user'),
      });
      setKeyCheckResults((prev) => ({
        ...prev,
        [trimmed]: result,
      }));
    } catch {
      // Aborted or unexpected
    } finally {
      setActiveCheckIndex(null);
    }
  };

  const handleCheckAllKeys = async () => {
    if (isCheckingAll) return;

    // Chỉ kiểm tra các key chưa được kiểm tra hoặc bị dính lỗi 429 (quá hạn mức)
    const targetEntries = nonEmptyEntries.filter((item) => {
      const res = keyCheckResults[item.key];
      if (!res || res.status === 'idle') return true;
      if (res.status === 'error' && (res.statusCode === 429 || res.errorSummary?.includes('429') || res.errorDetail?.includes('429'))) {
        return true;
      }
      return false;
    });

    if (targetEntries.length === 0) return;

    const controller = new AbortController();
    batchAbortRef.current = controller;

    setIsCheckingAll(true);
    setBatchProgress({ done: 0, total: targetEntries.length });

    let completed = 0;
    try {
      // Chạy tuần tự các key cần kiểm tra với nhịp 5 giây/key
      for (const entry of targetEntries) {
        if (controller.signal.aborted) break;
        setActiveCheckIndex(entry.idx);
        setKeyCheckResults((prev) => ({
          ...prev,
          [entry.key]: { key: entry.key, status: 'checking' },
        }));

        try {
          const result = await checkSingleUserApiKey({
            apiKey: entry.key,
            keyIndex: entry.idx,
            settings: getProspectiveSettings('user'),
            signal: controller.signal,
          });
          if (controller.signal.aborted) break;
          completed += 1;
          setBatchProgress({ done: completed, total: targetEntries.length });
          setKeyCheckResults((prev) => ({
            ...prev,
            [entry.key]: result,
          }));
        } catch (err: any) {
          if (err?.message === 'AbortError' || controller.signal.aborted) break;
          completed += 1;
          setBatchProgress({ done: completed, total: targetEntries.length });
        }

        // Đợi 5 giây giữa các key (nếu chưa phải key cuối và chưa hủy)
        if (entry !== targetEntries[targetEntries.length - 1] && !controller.signal.aborted) {
          const delayStart = Date.now();
          while (Date.now() - delayStart < 5000) {
            if (controller.signal.aborted) break;
            await new Promise((r) => setTimeout(r, 100));
          }
        }
      }
    } finally {
      setIsCheckingAll(false);
      setActiveCheckIndex(null);
      if (batchAbortRef.current === controller) {
        batchAbortRef.current = null;
      }
    }
  };

  const handleStopCheckAll = () => {
    batchAbortRef.current?.abort();
  };

  return (
    <div className="mt-4 p-4 bg-gray-800/50 rounded-lg border border-gray-700 relative">
      {isGuideOverlayActive && (
        <GuideMarker
          id="api-key-input"
          index={2}
          text="Bước 2: Nhập chìa khóa (API Key) bạn lấy từ Google vào đây. Hệ thống sẽ tự động xoay vòng nếu bạn nhập nhiều key."
          position="bottom"
          activeId={activeGuideId}
          onToggle={setActiveGuideId}
        />
      )}
      <label className="block text-sm font-medium text-gray-300 mb-1">
        {VIETNAMESE.geminiUserApiKeyLabel} (Hỗ trợ xoay tua nhiều key)
      </label>
      <p className="text-xs text-gray-400 mb-3">
        API Key cá nhân của bạn sẽ được lưu trữ cục bộ trong trình duyệt và chỉ được sử dụng để gửi yêu cầu trực tiếp đến Google AI.
      </p>

      <div className="flex flex-wrap gap-2 my-3 items-center">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => importFileRef.current?.click()}
          disabled={isCheckingAll}
        >
          Nhập từ file .txt
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onExportKeys}
        >
          Xuất ra file .txt
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={handleCheckAllKeys}
          disabled={isCheckingAll || nonEmptyEntries.length === 0}
          className="flex items-center gap-1.5 bg-emerald-700/80 hover:bg-emerald-600 text-white border border-emerald-500/40"
          title="Kiểm tra toàn bộ (5 giây/key) chỉ với các key chưa kiểm tra hoặc bị dính lỗi 429 (quá hạn mức)"
        >
          {isCheckingAll ? (
            <>
              <RefreshCw size={14} className="animate-spin" />
              Đang kiểm tra ({batchProgress.done}/{batchProgress.total})...
            </>
          ) : (
            <>
              <ShieldCheck size={14} />
              Kiểm tra toàn bộ (5s/key)
            </>
          )}
        </Button>
        {isCheckingAll && (
          <Button
            type="button"
            variant="danger"
            size="sm"
            onClick={handleStopCheckAll}
            className="flex items-center gap-1"
            title="Dừng quá trình kiểm tra hàng loạt"
          >
            <Square size={12} />
            Dừng
          </Button>
        )}
        <span className="text-xs text-gray-400 ml-auto sm:ml-2">
          (Hiện có: {nonEmptyEntries.length} key)
        </span>
      </div>

      {(validCount > 0 || errorCount > 0 || isCheckingAll) && (
        <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-950/70 border border-emerald-500/40 text-emerald-300">
            <CheckCircle2 size={13} className="text-emerald-400" />
            Khả dụng: <strong>{validCount}</strong>
          </span>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-red-950/70 border border-red-500/40 text-red-300">
            <XCircle size={13} className="text-red-400" />
            Lỗi: <strong>{errorCount}</strong>
          </span>
          {isCheckingAll && activeCheckIndex !== null && (
            <span className="text-amber-300 text-[11px]">
              Đang kiểm tra API Key #{activeCheckIndex + 1} (nhịp 3s/key)...
            </span>
          )}
        </div>
      )}

      <input
        type="file"
        ref={importFileRef}
        onChange={onImportFileChange}
        accept=".txt,text/plain"
        className="hidden"
      />

      <div className="space-y-4 max-h-[50vh] overflow-y-auto custom-scrollbar p-2 bg-gray-800/50 rounded-lg border border-gray-700">
        {userApiKeys.map((key, index) => {
          const trimmedKey = key.trim();
          const checkRes = trimmedKey ? keyCheckResults[trimmedKey] : undefined;
          const isTestingThis =
            activeCheckIndex === index || checkRes?.status === 'checking';
          const isValid = checkRes?.status === 'valid';
          const isError = checkRes?.status === 'error';

          const cardBorderClass = isTestingThis
            ? 'border-amber-500/60 bg-amber-950/15'
            : isValid
            ? 'border-emerald-500/60 bg-emerald-950/15'
            : isError
            ? 'border-red-500/60 bg-red-950/15'
            : 'border-gray-700 bg-gray-800/50';

          return (
            <div
              key={index}
              className={`p-3 border rounded-lg transition-colors ${cardBorderClass}`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <label
                  htmlFor={`gemini-api-key-${index}`}
                  className="block text-sm font-medium text-gray-300"
                >
                  {`API Key #${index + 1}`}
                </label>

                {isTestingThis ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                    <RefreshCw size={12} className="animate-spin" />
                    Đang kiểm tra...
                  </span>
                ) : isValid ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400">
                    <CheckCircle2 size={14} className="text-emerald-400" />
                    Khả dụng
                    {checkRes?.latencyMs !== undefined
                      ? ` (${(checkRes.latencyMs / 1000).toFixed(1)}s)`
                      : ''}
                  </span>
                ) : isError ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-400">
                    <XCircle size={14} className="text-red-400" />
                    {checkRes?.errorSummary || 'Lỗi'}
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2">
                <input
                  id={`gemini-api-key-${index}`}
                  type="password"
                  value={key}
                  onChange={(e) => onUserApiKeyChange(index, e.target.value)}
                  placeholder="Dán khóa API của bạn vào đây"
                  className="flex-grow min-w-0 p-3 bg-gray-900 border border-gray-600 rounded-md shadow-sm focus:ring-indigo-500 focus:border-indigo-500 text-gray-100 placeholder-gray-400 transition-colors"
                  aria-label={`Gemini API Key #${index + 1}`}
                />

                {/* Nút tích xanh / tích đỏ hiển thị kết quả & cho phép bấm kiểm tra lẻ */}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCheckSingleKey(key, index)}
                  disabled={!trimmedKey || isTestingThis || isCheckingAll}
                  className={`!p-2 flex-shrink-0 flex items-center justify-center border transition-colors ${
                    isValid
                      ? 'bg-emerald-600/25 border-emerald-500 text-emerald-400 hover:bg-emerald-600/35'
                      : isError
                      ? 'bg-red-600/25 border-red-500 text-red-400 hover:bg-red-600/35'
                      : 'bg-gray-850 border-gray-700 text-gray-400 hover:text-emerald-300 hover:bg-gray-700'
                  }`}
                  title={
                    isValid
                      ? `API Key #${index + 1} khả dụng - Bấm để kiểm tra lại`
                      : isError
                      ? `${checkRes?.errorSummary || 'Lỗi'} - Bấm để kiểm tra lại`
                      : 'Kiểm tra cơ học API Key này'
                  }
                  aria-label={`Kiểm tra API Key #${index + 1}`}
                >
                  {isTestingThis ? (
                    <RefreshCw size={18} className="animate-spin text-amber-400" />
                  ) : isValid ? (
                    <CheckCircle2 size={18} className="text-emerald-400" />
                  ) : isError ? (
                    <XCircle size={18} className="text-red-400" />
                  ) : (
                    <ShieldCheck size={18} />
                  )}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onCheckKeyAuthorizedModels(key, index)}
                  className="!p-2 flex-shrink-0 flex items-center justify-center text-indigo-400 hover:text-indigo-300 bg-gray-850 hover:bg-gray-700"
                  title="Xem danh sách model khả dụng của Key này"
                  disabled={isCheckingKeyModels && checkingKeyIndex === index}
                >
                  {isCheckingKeyModels && checkingKeyIndex === index ? (
                    <RefreshCw size={18} className="animate-spin" />
                  ) : (
                    <Search size={18} />
                  )}
                </Button>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={() => onRemoveApiKey(index)}
                  disabled={isCheckingAll}
                  className="!p-2 flex-shrink-0"
                  aria-label={`Xóa API Key #${index + 1}`}
                >
                  &times;
                </Button>
              </div>

              {isError && checkRes?.errorDetail && (
                <p className="mt-1.5 text-[11px] text-red-300/90 break-words leading-snug">
                  {checkRes.errorDetail}
                </p>
              )}
            </div>
          );
        })}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onAddApiKey}
          disabled={isCheckingAll}
          className="w-full mt-2 border-dashed"
        >
          + Thêm API Key
        </Button>
      </div>
      {error && (
        <p id="api-key-error" className="mt-1 text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
};
