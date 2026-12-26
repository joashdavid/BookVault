-- ============================================================================
-- BookVault — private storage buckets + ownership policies
-- Book files and covers are stored in PRIVATE buckets; access happens through
-- short-lived signed URLs issued by server route handlers after an ownership
-- check (GET /api/books/[bookId]/file, GET /api/books/[bookId]/cover).
-- ============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'book-files',
  'book-files',
  false,
  52428800, -- 50 MB
  array['application/pdf', 'application/epub+zip', 'application/octet-stream']
)
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'book-covers',
  'book-covers',
  false,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Objects are stored under "<auth.uid()>/..." so folder == owner.
create policy "book_files_user_objects"
  on storage.objects for all to authenticated
  using (
    bucket_id = 'book-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'book-files'
    and auth.uid()::text = (storage.foldername(name))[1]
  );

create policy "book_covers_user_objects"
  on storage.objects for all to authenticated
  using (
    bucket_id = 'book-covers'
    and auth.uid()::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'book-covers'
    and auth.uid()::text = (storage.foldername(name))[1]
  );
