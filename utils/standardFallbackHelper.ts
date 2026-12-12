import { ApiConfig } from '../types';
import { fallbackEventService } from '../services/fallbackEventService';

export interface RotatorLike {
  onError: (usedKey: string, isInvalidKey400: boolean, isRateLimit429?: boolean) => boolean;
}

export interface AdvanceModelKeyParams {
  error: any;
  currentModel: string;
  nextModel?: string;
  modelIndex: number;
  totalModels: number;
  activeKey: string;
  keyRotator: RotatorLike;
  is400: boolean;
  is429: boolean;
  signal?: AbortSignal;
  onResetStream?: () => void;
  throttle429Ms?: number;
  logPrefix?: string;
}

/**
 * Xử lý lỗi theo cơ chế Fallback chuẩn 1 vòng (Single-Pass Model Chain):
 * - Xoay sang API Key kế tiếp qua keyRotator.onError().
 * - Nếu không còn key hợp lệ (VD: toàn bộ key bị 400 Invalid Key) -> dừng chuỗi ngay.
 * - Nếu vẫn còn model kế tiếp trong danh sách -> cập nhật UI chuyển sang model & key kế tiếp.
 */
export async function advanceModelAndKeyOnError(
  params: AdvanceModelKeyParams
): Promise<{ shouldStopChain: boolean }> {
  const {
    error,
    currentModel,
    nextModel,
    modelIndex,
    totalModels,
    activeKey,
    keyRotator,
    is400,
    is429,
    signal,
    onResetStream,
    throttle429Ms = 2000,
    logPrefix = '[Standard Fallback]',
  } = params;

  if (error?.message === 'AbortError' || signal?.aborted) {
    fallbackEventService.stop();
    throw error?.message === 'AbortError' ? error : new Error('AbortError');
  }

  const hasMoreKeys = keyRotator.onError(activeKey, is400, is429);
  if (!hasMoreKeys) {
    console.warn(`${logPrefix} Không còn API Key hợp lệ nào để tiếp tục chuỗi fallback.`);
    return { shouldStopChain: true };
  }

  if (totalModels > 1 && modelIndex < totalModels - 1 && nextModel) {
    if (is429 && throttle429Ms > 0) {
      console.warn(
        `${logPrefix} 429 trên ${currentModel}, chờ ${(throttle429Ms / 1000).toFixed(1)}s rồi chuyển đồng thời sang Model [${nextModel}] + API Key kế tiếp...`
      );
      await new Promise((resolve) => setTimeout(resolve, throttle429Ms));
      if (signal?.aborted) {
        fallbackEventService.stop();
        throw new Error('AbortError');
      }
    }

    if (modelIndex === 0) {
      fallbackEventService.start(totalModels, currentModel);
    }
    fallbackEventService.nextAttempt(
      currentModel,
      nextModel,
      error?.message || 'Chuyển sang model & API key kế tiếp'
    );
    onResetStream?.();
  }

  return { shouldStopChain: false };
}

/**
 * Tạo chuỗi tóm tắt thông báo sau khi đã chạy đủ 1 vòng toàn bộ model trong danh sách mà vẫn lỗi.
 */
export function buildFailedChainSummary(modelChain: string[]): string {
  if (!modelChain || modelChain.length === 0) {
    return 'Tác vụ gọi API thất bại.';
  }
  const chainPreview = modelChain.join(' -> ');
  return `Đã chạy hết 1 vòng (${modelChain.length}/${modelChain.length} model) trong danh sách dự phòng nhưng đều gặp lỗi: ${chainPreview}`;
}

/**
 * Tạo bản sao ApiConfig chỉ chạy duy nhất model người dùng chọn từ Modal,
 * tắt toàn bộ danh sách fallback để tránh lặp lại chuỗi cũ.
 */
export function buildSingleModelRetrySettings(settings: ApiConfig, selectedModel: string): ApiConfig {
  return {
    ...settings,
    model: selectedModel,
    combatModel: selectedModel,
    economyModel: selectedModel,
    storyFallback: { mode: 'custom', customList: [] },
    combatFallback: { mode: 'custom', customList: [] },
    economyFallback: { mode: 'custom', customList: [] },
  };
}
