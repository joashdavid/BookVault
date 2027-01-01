import { notFound, redirect } from 'next/navigation';
import { BookOpen } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getBookWithMeta, getBookFileUrl } from '@/services/books.service';
import { listBookBookmarks } from '@/services/bookmarks.service';
import { listBookNotes } from '@/services/notes.service';
import { getAiStatus } from '@/services/ai.service';
import { ReaderShell } from '@/components/reader/reader-shell';
import { EmptyState } from '@/components/shared/empty-state';
import type { BookPosition } from '@/types';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Reader' };

export default async function ReaderPage({ params }: { params: { bookId: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const book = await getBookWithMeta(params.bookId).catch(() => null);
  if (!book) notFound();

  if (book.files.length === 0) {
    return (
      <EmptyState
        icon={BookOpen}
        title="No readable file"
        description={`“${book.title}” has no PDF or EPUB attached. Import it from Discover with a downloadable file, or upload one from its book page.`}
        action={{ label: 'Back to library', href: '/library' }}
      />
    );
  }

  // Pick the file the user was reading, else prefer EPUB for text reflow.
  const chosen =
    book.files.find((file) => file.id === book.progress?.book_file_id) ??
    book.files.find((file) => file.format === 'epub') ??
    book.files[0];

  const [{ url }, bookmarks, notes, ai, profileResult] = await Promise.all([
    getBookFileUrl(book.id, chosen.id),
    listBookBookmarks(book.id),
    listBookNotes(book.id),
    Promise.resolve(getAiStatus()),
    supabase.from('profiles').select('reading_mode').eq('id', user.id).maybeSingle(),
  ]);
  const profileRow = profileResult.data;

  const position = (book.progress?.position ?? null) as unknown as BookPosition | null;

  return (
    <ReaderShell
      book={{ id: book.id, title: book.title, author: book.author }}
      file={{ id: chosen.id, format: chosen.format, pageCount: chosen.page_count }}
      fileUrl={url}
      initialPosition={position}
      initialPercent={book.progress?.progress_percent ?? 0}
      initialStatus={book.progress?.status ?? 'not_started'}
      initialBookmarks={bookmarks}
      initialNotes={notes}
      aiConfigured={ai.aiConfigured}
      readingMode={profileRow?.reading_mode === 'single' ? 'single' : 'continuous'}
      backHref={`/library/${book.id}`}
    />
  );
}
