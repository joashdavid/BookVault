-- ============================================================================
-- BookVault — optional demo seed data
--
-- This file inserts a small sample library (public-domain classics) so the
-- dashboard, statistics and collections screens have realistic content.
--
-- Usage:
--   1. Sign up in the app once, then copy your user id (SQL editor:
--      `select id from auth.users;`)
--   2. Replace the UUID below, then run this file in the Supabase SQL editor
--      (or `supabase db execute --file supabase/seed.sql`).
--
-- Note: demo books are metadata + progress only — no files were uploaded,
-- so the reader shows the "no file attached" state until you upload one.
-- ============================================================================

do $$
declare
  target_user uuid := '00000000-0000-0000-0000-000000000000'; -- ← replace with your auth.users.id
  b_meditations uuid;
  b_pride uuid;
  b_art uuid;
  b_crime uuid;
  b_epictetus uuid;
  b_frankenstein uuid;
begin
  if target_user = '00000000-0000-0000-0000-000000000000' then
    raise notice 'seed.sql: replace the target_user UUID with your own user id first';
    return;
  end if;

  insert into public.books (user_id, title, author, description, category, publisher, published_date, language, page_count, source, external_links)
  values
    (target_user, 'Meditations', 'Marcus Aurelius',
     'The private reflections of the Roman emperor on duty, stoicism, mortality and the disciplined mind.',
     'Philosophy', 'Modern Library', 'c. 180 AD', 'en', 254, 'manual',
     '{"previewUrl":"https://www.gutenberg.org/ebooks/2680"}'::jsonb)
  returning id into b_meditations;

  insert into public.books (user_id, title, author, description, category, publisher, published_date, language, page_count, source)
  values
    (target_user, 'Pride and Prejudice', 'Jane Austen',
     'A sparkling comedy of manners in which Elizabeth Bennet and Mr. Darcy argue their way into love.',
     'Fiction', 'T. Egerton', '1813', 'en', 432, 'manual'),
    (target_user, 'The Art of War', 'Sun Tzu',
     'The classic treatise on strategy, leadership and conflict.',
     'Business', NULL, '5th century BC', 'en', 128, 'manual'),
    (target_user, 'Crime and Punishment', 'Fyodor Dostoevsky',
     'A destitute student commits a murder and unravels under the weight of conscience.',
     'Fiction', 'The Russian Messenger', '1866', 'en', 671, 'manual'),
    (target_user, 'Enchiridion', 'Epictetus',
     'A compact manual of Stoic ethical advice compiled by Arrian.',
     'Philosophy', NULL, 'c. 135 AD', 'en', 64, 'manual'),
    (target_user, 'Frankenstein', 'Mary Shelley',
     'Victor Frankenstein assembles a creature he cannot love; a gothic inquiry into creation and responsibility.',
     'Fiction', 'Lackington, Hughes, Harding, Mavor & Jones', '1818', 'en', 280, 'manual')
  returning id into b_pride;

  select id into b_art from public.books where user_id = target_user and title = 'The Art of War';
  select id into b_crime from public.books where user_id = target_user and title = 'Crime and Punishment';
  select id into b_epictetus from public.books where user_id = target_user and title = 'Enchiridion';
  select id into b_frankenstein from public.books where user_id = target_user and title = 'Frankenstein';

  -- reading progress: two in flight, one finished
  insert into public.reading_progress (user_id, book_id, status, position, progress_percent, total_reading_seconds, last_read_at, completed_at)
  values
    (target_user, b_meditations, 'reading', '{"type":"pdf","page":96,"scale":1.1}'::jsonb, 37.8, 5460, now() - interval '2 hours', null),
    (target_user, b_pride, 'reading', '{"type":"epub","cfi":"epubcfi(/6/14)","spineIndex":12}'::jsonb, 54.2, 9820, now() - interval '1 day', null),
    (target_user, b_crime, 'completed', '{"type":"pdf","page":671,"scale":1.0}'::jsonb, 100, 25200, now() - interval '9 days', now() - interval '9 days'),
    (target_user, b_art, 'not_started', '{}', 0, 0, null, null),
    (target_user, b_epictetus, 'reading', '{"type":"pdf","page":21,"scale":1.0}'::jsonb, 32.8, 2100, now() - interval '3 days', null),
    (target_user, b_frankenstein, 'not_started', '{}', 0, 0, null, null);

  -- a few reading sessions across the last week for the statistics charts
  insert into public.reading_sessions (user_id, book_id, seconds, started_at, ended_at)
  values
    (target_user, b_meditations, 2400, now() - interval '25 hours', now() - interval '24 hours'),
    (target_user, b_meditations, 1800, now() - interval '3 hours', now() - interval '2 hours'),
    (target_user, b_pride, 3600, now() - interval '26 hours', now() - interval '25 hours'),
    (target_user, b_pride, 1500, now() - interval '49 hours', now() - interval '48 hours'),
    (target_user, b_epictetus, 1200, now() - interval '73 hours', now() - interval '72 hours'),
    (target_user, b_crime, 4200, now() - interval '10 days', now() - interval '10 days' + interval '1 hour'),
    (target_user, b_meditations, 900, now() - interval '5 days', now() - interval '5 days' + interval '15 minutes');

  -- collections
  insert into public.collections (user_id, name, description, is_favorite)
  values
    (target_user, 'Philosophy', 'Stoics, ethics and the examined life.', true),
    (target_user, 'Fiction', 'Novels worth losing an afternoon to.', false),
    (target_user, 'Business', 'Strategy and decision-making.', false);

  insert into public.collection_books (collection_id, book_id, user_id)
  select c.id, bk.id, target_user
  from public.collections c
  join public.books bk on bk.user_id = target_user
  where (c.name = 'Philosophy' and bk.title in ('Meditations', 'Enchiridion'))
     or (c.name = 'Fiction' and bk.title in ('Pride and Prejudice', 'Crime and Punishment', 'Frankenstein'))
     or (c.name = 'Business' and bk.title = 'The Art of War');

  -- bookmarks & notes
  insert into public.bookmarks (user_id, book_id, page_number, chapter_title, label)
  values
    (target_user, b_meditations, 96, 'Book 6 — The universe is change', 'Worth re-reading'),
    (target_user, b_pride, null, 'Chapter 34', 'Darcy''s letter');

  insert into public.book_notes (user_id, book_id, page_number, location_label, content, highlight_text, color)
  values
    (target_user, b_meditations, 96, 'p. 96',
     'Aurelius keeps returning to the same trick: shrink the present moment down until it is the only thing that exists. Anxiety cannot survive that reduction.',
     'The universe is change; our life is what our thoughts make it.', 'yellow'),
    (target_user, b_epictetus, 21, 'p. 21',
     'The dichotomy of control again — distinguish what is up to me from what is not, and spend nothing on the second category.',
     'Some things are in our control and others not.', 'green');

  raise notice 'seed.sql: demo library created for %', target_user;
end $$;
