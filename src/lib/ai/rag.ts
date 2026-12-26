import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import { embedQuery } from './embeddings';
import { JINA_EMBEDDING_MODEL } from './jina';
import type { RetrievedChunk } from '@/types';

type RpcClient = Awaited<ReturnType<typeof createClient>>;

/**
 * Vector retrieval over the user's own chunks (RLS applies because the RPC is
 * security invoker). Optionally scoped to a single book. The embedding-model
 * guard keeps retrieval from ever mixing vectors produced by different models.
 * `client` is injectable for unit tests.
 */
export async function retrieveRelevantChunks(
  question: string,
  bookId: string | null,
  matchCount = 8,
  client?: RpcClient
): Promise<RetrievedChunk[]> {
  // Retrieval diagnostics (server logs only — never chunk content).
  const startedAt = Date.now();
  const embedding = await embedQuery(question);
  const supabase = client ?? createClient();

  const { data, error } = await supabase.rpc('match_book_chunks', {
    p_query_embedding: embedding,
    p_book_id: bookId ?? null,
    p_match_count: matchCount,
    p_embedding_model: JINA_EMBEDDING_MODEL,
  });
  if (error) {
    throw new ApiError(500, `Vector search failed: ${error.message}`, 'vector_search_failed');
  }

  const rows = data ?? [];
  console.info(
    `[rag] scope=${bookId ?? 'library'} model=${JINA_EMBEDDING_MODEL} match_count=${matchCount} ` +
      `retrieved=${rows.length} top_similarity=${rows.length > 0 ? Number(rows[0].similarity).toFixed(3) : 'n/a'} ` +
      `duration_ms=${Date.now() - startedAt}`
  );
  if (rows.length === 0) return [];

  const bookIds = [...new Set(rows.map((row) => row.book_id))];
  const { data: books, error: booksError } = await supabase
    .from('books')
    .select('id, title')
    .in('id', bookIds);
  if (booksError) {
    throw new ApiError(500, 'Could not resolve book titles.', 'internal_error');
  }
  const titleById = new Map((books ?? []).map((book) => [book.id, book.title]));

  return rows.map((row) => ({
    id: row.id,
    book_id: row.book_id,
    content: row.content,
    page_number: row.page_number,
    chapter_index: row.chapter_index,
    chapter_title: row.chapter_title,
    similarity: row.similarity,
    book_title: titleById.get(row.book_id) ?? 'Unknown book',
  }));
}
