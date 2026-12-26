-- ── Switch RAG embeddings to gemini-embedding-001 (768-d) ────────────────────
-- Embeddings move from NVIDIA's retrieval models to Google Gemini
-- (gemini-embedding-001 with outputDimensionality = 768). Gemini supports
-- 768 dimensions via Matryoshka truncation, so the historical vector(768)
-- schema is restored.
--
-- Vectors from different embedding models must never be mixed:
--   1. all stored embeddings are cleared here (a re-index is required), and
--   2. book_chunks gains an `embedding_model` stamp, and match_book_chunks
--      only returns chunks whose stamp matches the requested model.
--
-- Fresh installs get the same final shape from 20250101000000_init.sql; this
-- file also handles databases created with vector(1024) in the interim
-- (pgvector widens/narrows the type freely once the column is empty).

update public.book_chunks set embedding = null where embedding is not null;

drop index if exists public.book_chunks_embedding_idx;
alter table public.book_chunks alter column embedding type vector(768);
create index book_chunks_embedding_idx
  on public.book_chunks using hnsw (embedding vector_cosine_ops);

alter table public.book_chunks add column if not exists embedding_model text;

-- The search RPC accepts the configured model and skips chunks embedded by
-- anything else, so a half-re-indexed library can never return mismatched
-- vectors. Pass p_embedding_model = null to restore the pre-guard behavior.
create or replace function public.match_book_chunks(
  p_query_embedding vector(768),
  p_book_id uuid default null,
  p_match_count integer default 8,
  p_embedding_model text default null
)
returns table (
  id uuid,
  book_id uuid,
  content text,
  page_number integer,
  chapter_index integer,
  chapter_title text,
  similarity float
)
language sql
stable
security invoker
as $$
  select
    bc.id,
    bc.book_id,
    bc.content,
    bc.page_number,
    bc.chapter_index,
    bc.chapter_title,
    1 - (bc.embedding <=> p_query_embedding) as similarity
  from public.book_chunks bc
  where bc.user_id = auth.uid()
    and bc.embedding is not null
    and (p_embedding_model is null or bc.embedding_model = p_embedding_model)
    and (p_book_id is null or bc.book_id = p_book_id)
  order by bc.embedding <=> p_query_embedding
  limit greatest(coalesce(p_match_count, 8), 1);
$$;
