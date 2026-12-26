/**
 * Retry with exponential backoff + jitter for transient provider failures
 * (rate limits, provider 5xx, network blips). Non-retryable errors fail fast.
 * Delays are env-tunable so unit tests can shrink them to milliseconds.
 */
export interface RetryOptions {
  /** Total attempts including the first (default 5 → 1 try + 4 retries). */
  maxAttempts?: number;
  /** Base backoff in ms (default 2000, or AI_RETRY_BASE_DELAY_MS). */
  baseDelayMs?: number;
  /** Backoff ceiling in ms (default 60000, or AI_RETRY_MAX_DELAY_MS). */
  maxDelayMs?: number;
  /** Short label for server-side retry logs (never includes payloads). */
  label?: string;
}

/**
 * Errors worth retrying: rate limits, provider 5xx, network failures.
 * Auth errors, validation errors and 404s fail immediately.
 */
export function isRetryableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { status?: unknown; code?: unknown; message?: unknown };
  if (typeof err.status === 'number') {
    return err.status === 429 || (err.status >= 500 && err.status <= 599);
  }
  const text = `${err.code ?? ''} ${err.message ?? ''}`;
  return /429|rate.?limit|resource.?exhausted|too.?many.?requests|econnreset|econnrefused|etimedout|fetch failed|network error|unavailable/i.test(
    text
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxAttempts = options.maxAttempts ?? (Number(process.env.AI_RETRY_MAX_ATTEMPTS) || 5);
  const baseDelayMs = options.baseDelayMs ?? (Number(process.env.AI_RETRY_BASE_DELAY_MS) || 2000);
  const maxDelayMs = options.maxDelayMs ?? (Number(process.env.AI_RETRY_MAX_DELAY_MS) || 60000);

  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= maxAttempts || !isRetryableError(error)) throw error;
      const ceiling = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const wait = ceiling / 2 + Math.random() * (ceiling / 2);
      // Honour the provider's Retry-After hint when it supplied one.
      const retryAfterMs = (error as { retryAfterMs?: unknown }).retryAfterMs;
      const effectiveWait = typeof retryAfterMs === 'number' ? Math.max(wait, retryAfterMs) : wait;
      if (options.label) {
        console.warn(
          `[ai] ${options.label}: attempt ${attempt} hit a transient error — retrying in ${Math.round(effectiveWait)}ms`
        );
      }
      await sleep(effectiveWait);
    }
  }
  throw lastError;
}
