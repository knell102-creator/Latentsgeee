import { ApiConfig } from '../types';
import { getAiClient } from './aiClient';
import { apiRunningService } from './apiRunningService';
import { apiKeyManager } from '../utils/apiKeyManager';

export type UserApiKeyCheckStatus = 'idle' | 'checking' | 'valid' | 'error';

export interface UserApiKeyCheckResult {
  key: string;
  status: UserApiKeyCheckStatus;
  statusCode?: number;
  errorSummary?: string;
  errorDetail?: string;
  latencyMs?: number;
  modelUsed?: string;
  checkedAt?: number;
}

const DEFAULT_KEY_CHECK_INTERVAL_MS = 5000;
const SINGLE_KEY_CHECK_TIMEOUT_MS = 15000;

function extractErrorStatusCode(err: any, rawMsg: string): number | undefined {
  const direct = Number(err?.status || err?.statusCode || err?.code || err?.error?.code);
  if (!Number.isNaN(direct) && direct >= 400 && direct < 600) {
    return direct;
  }

  const jsonMatch =
    rawMsg.match(/"code"\s*:\s*(\d{3})/) ||
    rawMsg.match(/\b(400|401|403|404|408|429|500|502|503|504)\b/);
  if (jsonMatch && jsonMatch[1]) {
    const parsed = Number(jsonMatch[1]);
    if (!Number.isNaN(parsed) && parsed >= 400 && parsed < 600) {
      return parsed;
    }
  }

  const upper = rawMsg.toUpperCase();
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('RATE_LIMIT_EXCEEDED') || upper.includes('QUOTA')) {
    return 429;
  }
  if (upper.includes('API_KEY_INVALID') || upper.includes('API KEY NOT VALID') || upper.includes('INVALID_ARGUMENT')) {
    return 400;
  }
  if (upper.includes('PERMISSION_DENIED') || upper.includes('LEAKED')) {
    return 403;
  }
  if (upper.includes('UNAUTHORIZED')) {
    return 401;
  }
  if (upper.includes('NOT_FOUND')) {
    return 404;
  }
  if (upper.includes('TIMEOUT')) {
    return 408;
  }

  return undefined;
}

function formatKeyCheckError(err: any): {
  statusCode?: number;
  errorSummary: string;
  errorDetail: string;
  isRateLimit: boolean;
  isInvalidKey: boolean;
} {
  const rawMsg =
    typeof err === 'string'
      ? err
      : err?.message ||
        (() => {
          try {
            return JSON.stringify(err);
          } catch {
            return String(err || 'Lỗi không xác định');
          }
        })();

  const statusCode = extractErrorStatusCode(err, rawMsg);
  const upper = rawMsg.toUpperCase();

  const isRateLimit =
    statusCode === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('RATE_LIMIT_EXCEEDED') ||
    upper.includes('QUOTA EXCEEDED');

  const isInvalidKey =
    statusCode === 400 ||
    statusCode === 401 ||
    statusCode === 403 ||
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID') ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('LEAKED');

  let errorSummary = 'Lỗi kết nối';
  if (isRateLimit) {
    errorSummary = 'Lỗi 429 (Quá hạn mức / Quota)';
  } else if (upper.includes('API_KEY_INVALID') || upper.includes('API KEY NOT VALID')) {
    errorSummary = `Lỗi ${statusCode || 400} (Key không hợp lệ)`;
  } else if (statusCode === 403 || upper.includes('PERMISSION_DENIED') || upper.includes('LEAKED')) {
    errorSummary = `Lỗi 403 (Bị khóa / Không có quyền)`;
  } else if (statusCode === 401) {
    errorSummary = 'Lỗi 401 (Không được xác thực)';
  } else if (statusCode === 404) {
    errorSummary = 'Lỗi 404 (Không tìm thấy endpoint)';
  } else if (statusCode === 408 || upper.includes('TIMEOUT')) {
    errorSummary = 'Lỗi Timeout (Quá thời gian chờ)';
  } else if (statusCode) {
    errorSummary = `Lỗi ${statusCode}`;
  }

  const compactDetail = rawMsg.replace(/\s+/g, ' ').trim();
  const errorDetail = compactDetail.length > 220 ? `${compactDetail.slice(0, 220)}...` : compactDetail;

  return { statusCode, errorSummary, errorDetail, isRateLimit, isInvalidKey };
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  if (signal?.aborted) return Promise.resolve(false);

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      cleanup();
      resolve(true);
    }, ms);

    const onAbort = () => {
      clearTimeout(timer);
      cleanup();
      resolve(false);
    };

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Cơ chế cơ học kiểm tra tính hợp lệ của API Key cá nhân sử dụng trực tiếp
 * `getAiClient(...)` + `ai.models.list()` qua proxy `/api/gemini/proxy`,
 * đồng nhất hoàn toàn với cơ chế của nút kính lúp trong `services/geminiService.ts`.
 */
export async function checkSingleUserApiKey(params: {
  apiKey: string;
  keyIndex: number;
  settings: ApiConfig;
  signal?: AbortSignal;
}): Promise<UserApiKeyCheckResult> {
  const { apiKey, keyIndex, settings, signal } = params;
  const trimmedKey = (apiKey || '').trim();

  if (!trimmedKey) {
    return {
      key: '',
      status: 'error',
      errorSummary: 'Key trống',
      errorDetail: 'Chưa nhập giá trị API Key.',
      checkedAt: Date.now(),
    };
  }

  const startTime = Date.now();
  const apiKeyLabel = `Key Cá Nhân #${keyIndex + 1}`;
  const purpose = 'Kiểm tra cơ học API Key qua ai.models.list()';
  const taskId = apiRunningService.start('models.list', apiKeyLabel, purpose, 'list-models');

  const requestController = new AbortController();
  let timedOut = false;
  let timeoutTimer: ReturnType<typeof setTimeout> | null = setTimeout(() => {
    timedOut = true;
    requestController.abort();
  }, SINGLE_KEY_CHECK_TIMEOUT_MS);

  const onParentAbort = () => {
    requestController.abort();
  };
  if (signal?.aborted) {
    requestController.abort();
  } else {
    signal?.addEventListener('abort', onParentAbort, { once: true });
  }

  try {
    if (signal?.aborted) {
      throw new Error('AbortError');
    }

    const isolatedSettings: ApiConfig = {
      ...settings,
      apiKeySource: 'user',
      proxyUrl: '',
      proxyKey: '',
      proxyUrl2: '',
      proxyKey2: '',
    };

    const ai = getAiClient(isolatedSettings, trimmedKey);
    const pager = await ai.models.list({
      config: {
        abortSignal: requestController.signal,
      },
    });

    if (signal?.aborted) {
      throw new Error('AbortError');
    }

    const modelCount = Array.isArray(pager?.page) ? pager.page.length : 0;
    const latencyMs = Date.now() - startTime;
    const durationSec = (latencyMs / 1000).toFixed(1);

    apiKeyManager.clearKeyStatus(trimmedKey);
    console.log(
      `[Kiểm Tra Key List] Nguồn: Key Cá Nhân | api key #${keyIndex + 1} : ai.models.list (${modelCount} model) : ${durationSec}s : ${purpose} : services/userApiKeyCheckService.ts`
    );
    apiRunningService.stop(taskId, `Hợp lệ (${durationSec}s)`);

    return {
      key: trimmedKey,
      status: 'valid',
      latencyMs,
      modelUsed: 'ai.models.list',
      checkedAt: Date.now(),
    };
  } catch (err: any) {
    const latencyMs = Date.now() - startTime;
    const durationSec = (latencyMs / 1000).toFixed(1);

    if (signal?.aborted || (err?.message === 'AbortError' && !timedOut)) {
      apiRunningService.stop(taskId, 'Đã dừng kiểm tra');
      throw new Error('AbortError');
    }

    const effectiveErr = timedOut
      ? new Error(`Timeout: Không nhận được phản hồi danh sách model sau ${SINGLE_KEY_CHECK_TIMEOUT_MS / 1000}s`)
      : err;

    const parsed = formatKeyCheckError(effectiveErr);
    if (parsed.isRateLimit) {
      apiKeyManager.markRateLimited(trimmedKey);
    } else if (parsed.isInvalidKey) {
      apiKeyManager.markAsInvalid(trimmedKey);
    }

    console.warn(
      `[Kiểm Tra Key List Lỗi] Nguồn: Key Cá Nhân | api key #${keyIndex + 1} : ai.models.list : ${durationSec}s : ${parsed.errorSummary} : services/userApiKeyCheckService.ts`
    );
    apiRunningService.stop(taskId, `${parsed.errorSummary} (${durationSec}s)`);

    return {
      key: trimmedKey,
      status: 'error',
      statusCode: parsed.statusCode,
      errorSummary: parsed.errorSummary,
      errorDetail: parsed.errorDetail,
      latencyMs,
      modelUsed: 'ai.models.list',
      checkedAt: Date.now(),
    };
  } finally {
    if (timeoutTimer) {
      clearTimeout(timeoutTimer);
      timeoutTimer = null;
    }
    signal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Kiểm tra tuần tự toàn bộ danh sách API Key cá nhân theo nhịp 3 giây / 1 key bằng cơ chế ai.models.list().
 */
export async function checkAllUserApiKeysSequentially(params: {
  keys: string[];
  settings: ApiConfig;
  intervalMs?: number;
  signal?: AbortSignal;
  onKeyStart?: (index: number, key: string) => void;
  onKeyResult: (index: number, key: string, result: UserApiKeyCheckResult) => void;
}): Promise<void> {
  const {
    keys,
    settings,
    intervalMs = DEFAULT_KEY_CHECK_INTERVAL_MS,
    signal,
    onKeyStart,
    onKeyResult,
  } = params;

  const targetIndices = keys
    .map((k, idx) => ({ trimmed: (k || '').trim(), idx }))
    .filter((item) => item.trimmed !== '');

  for (let pos = 0; pos < targetIndices.length; pos++) {
    if (signal?.aborted) break;

    const { trimmed, idx } = targetIndices[pos];
    const cycleStart = Date.now();
    onKeyStart?.(idx, trimmed);

    try {
      const result = await checkSingleUserApiKey({
        apiKey: trimmed,
        keyIndex: idx,
        settings,
        signal,
      });
      if (signal?.aborted) break;
      onKeyResult(idx, trimmed, result);
    } catch (err: any) {
      if (err?.message === 'AbortError' || signal?.aborted) {
        break;
      }
      const parsed = formatKeyCheckError(err);
      onKeyResult(idx, trimmed, {
        key: trimmed,
        status: 'error',
        statusCode: parsed.statusCode,
        errorSummary: parsed.errorSummary,
        errorDetail: parsed.errorDetail,
        checkedAt: Date.now(),
      });
    }

    if (pos < targetIndices.length - 1 && !signal?.aborted) {
      const elapsed = Date.now() - cycleStart;
      const delayMs = Math.max(300, intervalMs - elapsed);
      const shouldContinue = await waitWithAbort(delayMs, signal);
      if (!shouldContinue) break;
    }
  }
}
