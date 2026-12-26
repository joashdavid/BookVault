import { describe, expect, it, vi } from 'vitest';
import { isRetryableError, withRetry } from '@/lib/ai/retry';

const err = (partial: Record<string, unknown>) => Object.assign(new Error('boom'), partial);

describe('isRetryableError', () => {
  it('retries 429 and 5xx by status, never auth/404', () => {
    expect(isRetryableError(err({ status: 429 }))).toBe(true);
    expect(isRetryableError(err({ status: 503 }))).toBe(true);
    expect(isRetryableError(err({ status: 401 }))).toBe(false);
    expect(isRetryableError(err({ status: 404 }))).toBe(false);
  });

  it('retries rate-limit and network errors without a status field', () => {
    expect(isRetryableError(new Error('[429 Too Many Requests] RESOURCE_EXHAUSTED'))).toBe(true);
    expect(isRetryableError(new Error('fetch failed'))).toBe(true);
    expect(isRetryableError(new Error('API key not valid'))).toBe(false);
  });
});

describe('withRetry', () => {
  it('retries transient failures and eventually succeeds', async () => {
    let calls = 0;
    const fn = vi.fn(async () => {
      calls += 1;
      if (calls < 3) throw err({ status: 503 });
      return 'ok';
    });
    await expect(withRetry(fn, { label: 'test' })).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('fails fast on non-retryable errors', async () => {
    const fn = vi.fn(async () => {
      throw err({ status: 401 });
    });
    await expect(withRetry(fn)).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('gives up after maxAttempts', async () => {
    const fn = vi.fn(async () => {
      throw err({ status: 429 });
    });
    await expect(withRetry(fn, { maxAttempts: 2 })).rejects.toThrow();
    expect(fn).toHaveBeenCalledTimes(2);
  });
});
