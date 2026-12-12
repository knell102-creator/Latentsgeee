
const invalidKeys = new Set<string>();
const rateLimitedKeys = new Map<string, number>();

export const apiKeyManager = {
  markAsInvalid: (key: string) => {
    if (key && key.trim() !== '') {
      invalidKeys.add(key);
      rateLimitedKeys.delete(key);
      console.warn(`[apiKeyManager] Key blacklisted: ${key.slice(-4)}`);
    }
  },
  isInvalid: (key: string) => {
    if (!key) return false;
    return invalidKeys.has(key);
  },
  markRateLimited: (key: string, cooldownMs: number = 60000) => {
    if (key && key.trim() !== '' && !invalidKeys.has(key)) {
      rateLimitedKeys.set(key, Date.now() + cooldownMs);
      console.info(`[apiKeyManager] Key rate-limited (${Math.round(cooldownMs / 1000)}s cooldown): ${key.slice(-4)}`);
    }
  },
  isRateLimited: (key: string) => {
    if (!key) return false;
    const expiry = rateLimitedKeys.get(key);
    if (!expiry) return false;
    if (Date.now() >= expiry) {
      rateLimitedKeys.delete(key);
      return false;
    }
    return true;
  },
  filterValidKeys: (keys: string[]) => {
    if (!keys) return [];
    const nonInvalid = keys.filter(k => k && k.trim() !== '' && !invalidKeys.has(k));
    const healthy = nonInvalid.filter(k => !apiKeyManager.isRateLimited(k));
    return healthy.length > 0 ? healthy : nonInvalid;
  },
  getInvalidKeysCount: () => invalidKeys.size,
  clearKeyStatus: (key: string) => {
    if (key && key.trim() !== '') {
      invalidKeys.delete(key);
      rateLimitedKeys.delete(key);
    }
  },
  clearRateLimits: () => rateLimitedKeys.clear(),
  clearBlacklist: () => {
    invalidKeys.clear();
    rateLimitedKeys.clear();
  }
};
