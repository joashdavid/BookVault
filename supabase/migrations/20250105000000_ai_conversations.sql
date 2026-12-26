-- ── Persistent AI chat history (idempotent ensure-migration) ─────────────────
-- NOTE: 20250101000000_init.sql already creates these tables with the SAME
-- definitions; this file originally duplicated them and would fail on a fresh
-- database ("relation already exists"). It now ensures the objects exist with
-- identical definitions — safe to replay on fresh AND existing projects, and
-- it preserves every existing row, policy and index (nothing is dropped).
--
-- Conversations live per user (RLS enforced), optionally scoped to one book.
-- Messages keep the exact assistant citations (JSONB) so history restores the
-- source chips. updated_at is maintained by a trigger on message insert.
--
-- Reversible with:
--   drop table if exists public.ai_messages;
--   drop table if exists public.ai_conversations;
--   drop function if exists public.touch_ai_conversation();

create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New conversation',
  book_id uuid references public.books(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_conversation_idx on public.ai_messages (conversation_id, created_at);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;

-- Policies: drop-then-create keeps replay safe (the definitions below are the
-- single source of truth and match init.sql exactly).
drop policy if exists "ai_conversations_select_own" on public.ai_conversations;
create policy "ai_conversations_select_own" on public.ai_conversations for select using (auth.uid() = user_id);
drop policy if exists "ai_conversations_insert_own" on public.ai_conversations;
create policy "ai_conversations_insert_own" on public.ai_conversations for insert with check (auth.uid() = user_id);
drop policy if exists "ai_conversations_update_own" on public.ai_conversations;
create policy "ai_conversations_update_own" on public.ai_conversations for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "ai_conversations_delete_own" on public.ai_conversations;
create policy "ai_conversations_delete_own" on public.ai_conversations for delete using (auth.uid() = user_id);

-- Messages: readable by the owner; insertable only into a conversation the
-- caller owns (the exists() check prevents cross-owner inserts even when the
-- client-supplied user_id is correct).
drop policy if exists "ai_messages_select_own" on public.ai_messages;
create policy "ai_messages_select_own" on public.ai_messages for select using (auth.uid() = user_id);
drop policy if exists "ai_messages_insert_own" on public.ai_messages;
create policy "ai_messages_insert_own" on public.ai_messages for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.ai_conversations c
      where c.id = conversation_id and c.user_id = auth.uid()
    )
  );
drop policy if exists "ai_messages_update_own" on public.ai_messages;
create policy "ai_messages_update_own" on public.ai_messages for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "ai_messages_delete_own" on public.ai_messages;
create policy "ai_messages_delete_own" on public.ai_messages for delete using (auth.uid() = user_id);

-- Keep conversation updated_at fresh on every new message.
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

drop trigger if exists ai_messages_touch_conversation on public.ai_messages;
create trigger ai_messages_touch_conversation
  after insert on public.ai_messages
  for each row execute function public.touch_ai_conversation();
