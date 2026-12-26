-- ============================================================================
-- BookVault — initial schema
-- Tables: profiles, books, book_files, collections, collection_books,
--         reading_progress, reading_sessions, bookmarks, book_notes,
--         book_chunks (pgvector), ingestion_jobs
-- All user-owned rows are protected with Row Level Security.
-- ============================================================================

create extension if not exists vector;

-- ── helper: updated_at maintenance ───────────────────────────────────────────
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ── profiles ─────────────────────────────────────────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_url text,
  daily_reading_goal_minutes integer not null default 30 check (daily_reading_goal_minutes between 0 and 1440),
  auto_ingest boolean not null default true,
  reading_mode text not null default 'continuous' check (reading_mode in ('single', 'continuous')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-create a profile whenever a user signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ── books ────────────────────────────────────────────────────────────────────
create table public.books (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 500),
  author text,
  description text,
  category text,                -- genre / subject, e.g. Philosophy
  isbn text,
  publisher text,
  published_date text,          -- sources use wildly different formats; keep text
  language text not null default 'en',
  page_count integer,
  cover_path text,              -- object path inside the private `book-covers` bucket
  source text not null default 'upload'
    check (source in ('upload', 'manual', 'google_books', 'open_library', 'gutenberg')),
  source_id text,               -- external id (volumeId, OLID, Gutenberg id)
  external_links jsonb not null default '{}'::jsonb,
  -- preview / purchase / library links for books whose files cannot be
  -- downloaded for copyright reasons
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index books_user_source_unique
  on public.books (user_id, source, source_id)
  where source_id is not null;

create index books_user_created_idx on public.books (user_id, created_at desc);
create index books_user_title_idx on public.books (user_id, lower(title));
create index books_user_author_idx on public.books (user_id, lower(author));
create index books_user_category_idx on public.books (user_id, category);

-- ── book_files (one book can exist in multiple formats) ─────────────────────
create table public.book_files (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  storage_path text not null,   -- object path inside the private `book-files` bucket
  format text not null check (format in ('pdf', 'epub')),
  file_size_bytes bigint check (file_size_bytes >= 0),
  page_count integer,
  word_count integer,
  created_at timestamptz not null default now()
);

create unique index book_files_book_format_unique on public.book_files (book_id, format);
create index book_files_book_idx on public.book_files (book_id);

-- ── collections (books can belong to many) ───────────────────────────────────
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index collections_user_name_unique on public.collections (user_id, name);
create index collections_user_idx on public.collections (user_id);

create table public.collection_books (
  collection_id uuid not null references public.collections(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (collection_id, book_id)
);

create index collection_books_book_idx on public.collection_books (book_id);
create index collection_books_user_idx on public.collection_books (user_id);

-- ── reading_progress (one row per user per book) ─────────────────────────────
create table public.reading_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  book_file_id uuid references public.book_files(id) on delete set null,
  status text not null default 'not_started'
    check (status in ('not_started', 'reading', 'completed')),
  -- format-specific resume position:
  -- { "type": "pdf",  "page": 42, "scale": 1.2 }
  -- { "type": "epub", "cfi": "epubcfi(/6/14!...)", "spineIndex": 3, "href": "ch02.xhtml" }
  position jsonb not null default '{}'::jsonb,
  progress_percent numeric not null default 0 check (progress_percent between 0 and 100),
  total_reading_seconds integer not null default 0 check (total_reading_seconds >= 0),
  last_read_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, book_id)
);

create index reading_progress_user_recent_idx on public.reading_progress (user_id, last_read_at desc);

-- ── reading_sessions (fine-grained data for the statistics page) ────────────
create table public.reading_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  seconds integer not null check (seconds > 0),
  started_at timestamptz not null default now(),
  ended_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index reading_sessions_user_day_idx on public.reading_sessions (user_id, started_at desc);

-- ── bookmarks ────────────────────────────────────────────────────────────────
create table public.bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  page_number integer,
  cfi text,
  chapter_title text,
  label text not null default 'Bookmark',
  color text not null default 'amber' check (color in ('amber', 'indigo', 'emerald', 'rose')),
  created_at timestamptz not null default now()
);

create index bookmarks_book_idx on public.bookmarks (book_id);
create index bookmarks_user_recent_idx on public.bookmarks (user_id, created_at desc);

-- ── notes & highlights ───────────────────────────────────────────────────────
create table public.book_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  page_number integer,
  cfi text,
  location_label text,          -- human readable, e.g. "p. 42" or "Ch. 3 — The Garden"
  content text not null check (char_length(content) between 1 and 10000),
  highlight_text text,
  color text not null default 'yellow' check (color in ('yellow', 'green', 'blue', 'pink')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index book_notes_book_idx on public.book_notes (book_id);
create index book_notes_user_recent_idx on public.book_notes (user_id, created_at desc);

-- ── ingestion_jobs (AI processing pipeline status) ───────────────────────────
create table public.ingestion_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'completed', 'failed')),
  progress integer not null default 0 check (progress between 0 and 100),
  error text,
  chunks_created integer,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index ingestion_jobs_book_idx on public.ingestion_jobs (book_id, created_at desc);

-- ── book_chunks (RAG knowledge base) ─────────────────────────────────────────
create table public.book_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  book_id uuid not null references public.books(id) on delete cascade,
  book_file_id uuid references public.book_files(id) on delete cascade,
  chunk_index integer not null,
  content text not null,
  token_count integer,
  page_number integer,          -- PDF page for precise citations
  chapter_index integer,        -- EPUB spine position
  chapter_title text,
  embedding vector(768),        -- gemini-embedding-001 (outputDimensionality=768)
  embedding_model text,         -- model stamp so retrieval never mixes vector sources
  created_at timestamptz not null default now()
);

create index book_chunks_book_idx on public.book_chunks (book_id);
create index book_chunks_book_chunk_idx on public.book_chunks (book_id, chunk_index);
create index book_chunks_embedding_idx
  on public.book_chunks using hnsw (embedding vector_cosine_ops);

-- ── RPC: upsert reading progress atomically (client heartbeats call this) ───
create or replace function public.upsert_reading_progress(
  p_book_id uuid,
  p_position jsonb,
  p_progress_percent numeric default null,
  p_seconds_delta integer default 0,
  p_book_file_id uuid default null,
  p_status text default null
)
returns void
language plpgsql
security invoker
as $$
declare
  uid uuid := auth.uid();
  now_ts timestamptz := now();
  current_status text;
  new_status text;
  delta integer := greatest(coalesce(p_seconds_delta, 0), 0);
begin
  if uid is null then
    raise exception 'AUTH_REQUIRED';
  end if;

  select status into current_status
  from public.reading_progress
  where user_id = uid and book_id = p_book_id;

  new_status := coalesce(
    p_status,
    case
      when current_status = 'completed' then 'completed'
      when coalesce(p_progress_percent, 0) >= 99.5 then 'completed'
      when coalesce(p_progress_percent, 0) > 0 then 'reading'
      else coalesce(current_status, 'reading')
    end
  );

  insert into public.reading_progress (
    user_id, book_id, book_file_id, status, position, progress_percent,
    total_reading_seconds, last_read_at, completed_at, created_at, updated_at
  ) values (
    uid, p_book_id, p_book_file_id, new_status,
    coalesce(p_position, '{}'::jsonb),
    coalesce(p_progress_percent, 0), delta, now_ts,
    case when new_status = 'completed' then now_ts end, now_ts, now_ts
  )
  on conflict (user_id, book_id) do update set
    book_file_id = coalesce(excluded.book_file_id, reading_progress.book_file_id),
    status = excluded.status,
    position = excluded.position,
    progress_percent = coalesce(p_progress_percent, reading_progress.progress_percent),
    total_reading_seconds = reading_progress.total_reading_seconds + delta,
    last_read_at = excluded.last_read_at,
    completed_at = coalesce(reading_progress.completed_at, excluded.completed_at),
    updated_at = excluded.updated_at;

  if delta > 0 then
    insert into public.reading_sessions (user_id, book_id, seconds, started_at, ended_at)
    values (uid, p_book_id, delta, now_ts - make_interval(secs => delta), now_ts);
  end if;
end;
$$;

-- ── RPC: vector similarity search (security invoker → RLS applies) ──────────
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

-- ── AI chat history (persistent assistant conversations) ────────────────────
create table public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  book_id uuid references public.books(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index ai_messages_conversation_idx on public.ai_messages (conversation_id, created_at);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

create policy "ai_conversations_select_own" on public.ai_conversations for select using (auth.uid() = user_id);
create policy "ai_conversations_insert_own" on public.ai_conversations for insert with check (auth.uid() = user_id);
create policy "ai_conversations_update_own" on public.ai_conversations for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "ai_conversations_delete_own" on public.ai_conversations for delete using (auth.uid() = user_id);
create policy "ai_messages_select_own" on public.ai_messages for select using (auth.uid() = user_id);
create policy "ai_messages_insert_own" on public.ai_messages for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.ai_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );
create policy "ai_messages_update_own" on public.ai_messages for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "ai_messages_delete_own" on public.ai_messages for delete using (auth.uid() = user_id);

create or replace function public.touch_ai_conversation()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  update public.ai_conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

create trigger ai_messages_touch_conversation
  after insert on public.ai_messages
  for each row execute function public.touch_ai_conversation();

-- ── updated_at triggers ──────────────────────────────────────────────────────
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger books_updated_at before update on public.books
  for each row execute function public.set_updated_at();
create trigger collections_updated_at before update on public.collections
  for each row execute function public.set_updated_at();
create trigger reading_progress_updated_at before update on public.reading_progress
  for each row execute function public.set_updated_at();
create trigger book_notes_updated_at before update on public.book_notes
  for each row execute function public.set_updated_at();
create trigger ingestion_jobs_updated_at before update on public.ingestion_jobs
  for each row execute function public.set_updated_at();

-- ============================================================================
-- Row Level Security — every user only ever sees their own data.
-- ============================================================================
alter table public.profiles enable row level security;
alter table public.books enable row level security;
alter table public.book_files enable row level security;
alter table public.collections enable row level security;
alter table public.collection_books enable row level security;
alter table public.reading_progress enable row level security;
alter table public.reading_sessions enable row level security;
alter table public.bookmarks enable row level security;
alter table public.book_notes enable row level security;
alter table public.ingestion_jobs enable row level security;
alter table public.book_chunks enable row level security;

-- profiles: self only
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);

-- books
create policy "books_select_own" on public.books for select using (auth.uid() = user_id);
create policy "books_insert_own" on public.books for insert with check (auth.uid() = user_id);
create policy "books_update_own" on public.books for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "books_delete_own" on public.books for delete using (auth.uid() = user_id);

-- book_files
create policy "book_files_select_own" on public.book_files for select using (auth.uid() = user_id);
create policy "book_files_insert_own" on public.book_files for insert with check (auth.uid() = user_id);
create policy "book_files_update_own" on public.book_files for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "book_files_delete_own" on public.book_files for delete using (auth.uid() = user_id);

-- collections
create policy "collections_select_own" on public.collections for select using (auth.uid() = user_id);
create policy "collections_insert_own" on public.collections for insert with check (auth.uid() = user_id);
create policy "collections_update_own" on public.collections for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "collections_delete_own" on public.collections for delete using (auth.uid() = user_id);

-- collection_books
create policy "collection_books_select_own" on public.collection_books for select using (auth.uid() = user_id);
create policy "collection_books_insert_own" on public.collection_books for insert with check (auth.uid() = user_id);
create policy "collection_books_delete_own" on public.collection_books for delete using (auth.uid() = user_id);

-- reading_progress
create policy "reading_progress_select_own" on public.reading_progress for select using (auth.uid() = user_id);
create policy "reading_progress_insert_own" on public.reading_progress for insert with check (auth.uid() = user_id);
create policy "reading_progress_update_own" on public.reading_progress for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "reading_progress_delete_own" on public.reading_progress for delete using (auth.uid() = user_id);

-- reading_sessions
create policy "reading_sessions_select_own" on public.reading_sessions for select using (auth.uid() = user_id);
create policy "reading_sessions_insert_own" on public.reading_sessions for insert with check (auth.uid() = user_id);

-- bookmarks
create policy "bookmarks_select_own" on public.bookmarks for select using (auth.uid() = user_id);
create policy "bookmarks_insert_own" on public.bookmarks for insert with check (auth.uid() = user_id);
create policy "bookmarks_update_own" on public.bookmarks for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "bookmarks_delete_own" on public.bookmarks for delete using (auth.uid() = user_id);

-- book_notes
create policy "book_notes_select_own" on public.book_notes for select using (auth.uid() = user_id);
create policy "book_notes_insert_own" on public.book_notes for insert with check (auth.uid() = user_id);
create policy "book_notes_update_own" on public.book_notes for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "book_notes_delete_own" on public.book_notes for delete using (auth.uid() = user_id);

-- ingestion_jobs: users may read/create/cancel their own; the server-side
-- pipeline updates rows with the service-role key (bypasses RLS).
create policy "ingestion_jobs_select_own" on public.ingestion_jobs for select using (auth.uid() = user_id);
create policy "ingestion_jobs_insert_own" on public.ingestion_jobs for insert with check (auth.uid() = user_id);
create policy "ingestion_jobs_delete_own" on public.ingestion_jobs for delete using (auth.uid() = user_id);

-- book_chunks: read-only for the owner (written only by the server pipeline);
-- the invoker-rights match_book_chunks RPC therefore honours ownership too.
create policy "book_chunks_select_own" on public.book_chunks for select using (auth.uid() = user_id);
