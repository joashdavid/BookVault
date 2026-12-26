import { beforeEach, describe, expect, it, vi } from 'vitest';

const { embedQueryMock } = vi.hoisted(() => ({ embedQueryMock: vi.fn() }));

vi.mock('@/lib/ai/embeddings', () => ({
  embedQuery: (...args: unknown[]) => embedQueryMock(...args),
}));

import { retrieveRelevantChunks } from '@/lib/ai/rag';
import { JINA_EMBEDDING_MODEL } from '@/lib/ai/jina';

type Client = Awaited<ReturnType<typeof import('@/lib/supabase/server').createClient>>;

function fakeClient(
  rpcResult: { data: unknown; error: unknown },
  booksResult: { data: unknown; error: unknown }
): Client {
  return {
    rpc: vi.fn(async () => rpcResult),
    from: () => ({
      select: () => ({
        in: async () => booksResult,
      }),
    }),
  } as unknown as Client;
}

beforeEach(() => {
  embedQueryMock.mockReset();
  embedQueryMock.mockResolvedValue(Array.from({ length: 768 }, () => 0.1));
});

describe('retrieveRelevantChunks (RAG retrieval)', () => {
  it('passes the embedding-model guard to the RPC and returns empty results as []', async () => {
    const client = fakeClient({ data: [], error: null }, { data: [], error: null });
    const result = await retrieveRelevantChunks('what is this about?', null, 5, client);
    expect(result).toEqual([]);
    expect(client.rpc).toHaveBeenCalledWith(
      'match_book_chunks',
      expect.objectContaining({
        p_embedding_model: JINA_EMBEDDING_MODEL,
        p_match_count: 5,
        p_book_id: null,
      })
    );
  });

  it('maps RPC rows to retrieved chunks with resolved book titles', async () => {
    const rows = [
      {
        id: 'c1',
        book_id: 'b1',
        content: 'The whale swallowed the boat.',
        page_number: 4,
        chapter_index: null,
        chapter_title: null,
        similarity: 0.9,
      },
    ];
    const client = fakeClient(
      { data: rows, error: null },
      { data: [{ id: 'b1', title: 'Moby Dick' }], error: null }
    );
    const result = await retrieveRelevantChunks('whale', 'b1', 8, client);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ book_title: 'Moby Dick', page_number: 4, similarity: 0.9 });
  });

  it('wraps RPC failures in a vector_search_failed ApiError', async () => {
    const client = fakeClient(
      { data: null, error: { message: 'function missing' } },
      { data: [], error: null }
    );
    await expect(retrieveRelevantChunks('q', null, 8, client)).rejects.toMatchObject({
      code: 'vector_search_failed',
    });
  });
});
