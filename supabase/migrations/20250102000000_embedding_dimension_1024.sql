-- ── Switch RAG embeddings to 1024-d (nvidia/nv-embedqa-e5-v5) ────────────────
-- The hosted NVIDIA API does not serve embeddinggemma (768-d): requests for it
-- 404 at NVIDIA's gateway ("404 page not found", nvcf-error-source:
-- gateway_rejected). This migration re-targets book_chunks at nv-embedqa-e5-v5,
-- NVIDIA's retrieval-optimised 1024-d embedding model (input_type field).
--
-- Fresh installs already get this shape from 20250101000000_init.sql; this
-- file only patches databases created before the switch.
--
-- Vectors stored under the old model are unusable and are cleared — re-run
-- "Index for AI" on each book afterwards.

update public.book_chunks set embedding = null where embedding is not null;

drop index if exists public.book_chunks_embedding_idx;
alter table public.book_chunks alter column embedding type vector(1024);
create index book_chunks_embedding_idx
  on public.book_chunks using hnsw (embedding vector_cosine_ops);

-- The search RPC must accept the new dimensionality.
create or replace function public.match_book_chunks(
  p_query_embedding vector(1024),
  p_book_id uuid default null,
  p_match_count integer default 8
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
    and (p_book_id is null or bc.book_id = p_book_id)
  order by bc.embedding <=> p_query_embedding
  limit greatest(coalesce(p_match_count, 8), 1);
$$;
