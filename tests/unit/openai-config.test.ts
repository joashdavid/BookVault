import { afterEach, describe, expect, it, vi } from 'vitest';

// openai.ts resolves env vars at module load — stub env, then import fresh.
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const loadModule = () => import('@/lib/ai/openai');

describe('NVIDIA chat configuration (embeddings live in gemini.ts)', () => {
  it('prefers NVIDIA_API_KEY over legacy aliases', async () => {
    vi.stubEnv('NVIDIA_API_KEY', 'nvapi-primary');
    vi.stubEnv('API_KEY', 'legacy');
    vi.stubEnv('OPENAI_API_KEY', 'old');
    const mod = await loadModule();
    expect(mod.isOpenAiConfigured()).toBe(true);
    expect(mod.getOpenAiClient().apiKey).toBe('nvapi-primary');
  });

  it('falls back to API_KEY when NVIDIA_API_KEY is absent', async () => {
    vi.stubEnv('NVIDIA_API_KEY', '');
    vi.stubEnv('API_KEY', 'legacy-key');
    const mod = await loadModule();
    expect(mod.getOpenAiClient().apiKey).toBe('legacy-key');
  });

  it('reports unconfigured without any key and refuses clients', async () => {
    vi.stubEnv('NVIDIA_API_KEY', '');
    vi.stubEnv('API_KEY', '');
    vi.stubEnv('OPENAI_API_KEY', '');
    const mod = await loadModule();
    expect(mod.isOpenAiConfigured()).toBe(false);
    expect(() => mod.getOpenAiClient()).toThrowError(/NVIDIA_API_KEY/);
  });
});

describe('throwIfModelMissing', () => {
  it('translates provider 404s into an actionable 502 ApiError', async () => {
    const mod = await loadModule();
    const e404 = Object.assign(new Error('404 page not found'), { status: 404 });
    try {
      mod.throwIfModelMissing(e404, 'nvidia/test-model');
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as { status?: number }).status).toBe(502);
      expect((err as { message: string }).message).toMatch(/ai:probe/);
    }
  });

  it('leaves other provider errors untouched', async () => {
    const mod = await loadModule();
    const e401 = Object.assign(new Error('invalid api key'), { status: 401 });
    expect(() => mod.throwIfModelMissing(e401, 'nvidia/test-model')).not.toThrow();
  });
});
