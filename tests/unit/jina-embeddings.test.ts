import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { embedQuery, embedTexts } from '@/lib/ai/embeddings';
import { resetAdaptiveBatchSize, INITIAL_BATCH_SIZE, currentBatchSize } from '@/lib/ai/embeddings';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('JINA_RETRY_MAX_ATTEMPTS', '3');
  vi.stubEnv('JINA_RETRY_BASE_DELAY_MS', '1');
  vi.stubEnv('JINA_RETRY_MAX_DELAY_MS', '2');
  resetAdaptiveBatchSize();
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (_url: string, init: { body: string }) => {
    const { input } = JSON.parse(init.body) as { input: string[] };
    return new Response(
      JSON.stringify({
        data: input.map((text, index) => ({
          index,
          embedding: Array.from({ length: 768 }, (_, i) => ((text.length + index + i) % 89) / 89),
        })),
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('embedTexts — Jina document embeddings', () => {
  it('batches inputs and preserves order across batches', async () => {
    const texts = Array.from({ length: INITIAL_BATCH_SIZE + 10 }, (_, i) => `chunk-${i}`);
    const vectors = await embedTexts(texts);
    expect(vectors.length).toBe(INITIAL_BATCH_SIZE + 10);
    expect(fetchMock).toHaveBeenCalledTimes(3); // adaptive batches: 8 + 9 + 3
    const secondBody = JSON.parse(fetchMock.mock.calls[1][1].body) as { input: string[] };
    expect(secondBody.input[0]).toBe('chunk-8');
    expect(vectors[8]).toEqual(
      Array.from({ length: 768 }, (_, i) => (('chunk-8'.length + i) % 89) / 89)
    );
  });

  it('requests jina-embeddings-v5-text-nano with retrieval.passage and 768 dims', async () => {
    await embedTexts(['hello world']);
    const [url, init] = fetchMock.mock.calls[0] as [string, { body: string }];
    expect(url).toBe('https://api.jina.ai/v1/embeddings');
    const body = JSON.parse(init.body) as {
      model: string;
      task: string;
      dimensions: number;
      input: string[];
    };
    expect(body.model).toBe('jina-embeddings-v5-text-nano');
    expect(body.task).toBe('retrieval.passage');
    expect(body.dimensions).toBe(768);
    expect(body.input).toEqual(['hello world']);
  });

  it('sends the Authorization header and never logs inputs', async () => {
    const logSpy = vi.spyOn(console, 'log');
    await embedTexts(['SECRET-PASSAGE-TEXT']);
    const init = fetchMock.mock.calls[0][1] as { headers: Record<string, string> };
    expect(init.headers.Authorization).toMatch(/^Bearer test-jina-key$/);
    expect(logSpy).not.toHaveBeenCalled();
    logSpy.mockRestore();
  });

  it('returns [] for empty input without calling the API', async () => {
    expect(await embedTexts([])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('embedQuery — Jina query embeddings', () => {
  it('uses retrieval.query with the same model and dimensions as documents', async () => {
    const vector = await embedQuery('what is this book about?');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body) as {
      model: string;
      task: string;
      dimensions: number;
    };
    expect(body.task).toBe('retrieval.query');
    expect(body.model).toBe('jina-embeddings-v5-text-nano');
    expect(body.dimensions).toBe(768);
    expect(vector.length).toBe(768);
  });
});

describe('Jina failure handling', () => {
  it('rejects vectors with the wrong dimensionality before they reach pgvector', async () => {
    fetchMock.mockImplementationOnce(async () =>
      new Response(
        JSON.stringify({ data: [{ index: 0, embedding: Array.from({ length: 512 }, () => 0.1) }] }),
        { status: 200 }
      )
    );
    await expect(embedTexts(['mismatch'])).rejects.toMatchObject({
      code: 'embeddings_dimension_mismatch',
    });
  });

  it('retries HTTP 429 with exponential backoff, honoring Retry-After', async () => {
    fetchMock
      .mockImplementationOnce(async () =>
        new Response(JSON.stringify({ detail: 'rate limited' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '1' },
        })
      )
      .mockImplementationOnce(async () =>
        new Response(
          JSON.stringify({ data: [{ index: 0, embedding: Array.from({ length: 768 }, () => 0.5) }] }),
          { status: 200 }
        )
      );
    const started = Date.now();
    const vectors = await embedTexts(['retry me']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(vectors[0].length).toBe(768);
    // Retry-After: 1 → the retry waits at least ~900ms (backoff would be ~5ms).
    expect(Date.now() - started).toBeGreaterThanOrEqual(800);
  }, 15000);

  it('halves the adaptive batch size when rate limits persist', async () => {
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ detail: 'rate limited' }), { status: 429 })
    );
    await expect(embedTexts(['x'])).rejects.toMatchObject({ code: 'embeddings_rate_limited' });
    expect(currentBatchSize()).toBe(Math.floor(INITIAL_BATCH_SIZE / 2));
    // The next successful call grows the batch back to the initial size.
    fetchMock.mockImplementationOnce(async (_url: string, init: { body: string }) => {
      const { input } = JSON.parse(init.body) as { input: string[] };
      return new Response(
        JSON.stringify({
          data: input.map((text, index) => ({
            index,
            embedding: Array.from({ length: 768 }, () => 0.5),
          })),
        }),
        { status: 200 }
      );
    });
    await embedQuery('ok');
    expect(currentBatchSize()).toBeGreaterThan(INITIAL_BATCH_SIZE / 2);
    expect(currentBatchSize()).toBeLessThanOrEqual(INITIAL_BATCH_SIZE);
  });

  it('maps permanent provider failures to a sanitized error and fails fast', async () => {
    fetchMock.mockImplementation(async () =>
      new Response(JSON.stringify({ detail: 'invalid api key' }), { status: 401 })
    );
    await expect(embedQuery('q')).rejects.toMatchObject({ code: 'embeddings_provider_error' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
