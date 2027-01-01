import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ArrowLeft, Bookmark as BookmarkIcon, NotebookPen } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { getBookWithMeta } from '@/services/books.service';
import { listBookNotes } from '@/services/notes.service';
import { listBookBookmarks } from '@/services/bookmarks.service';
import { getBookCoverUrl } from '@/services/books.service';
import { BookDetailActions } from '@/components/library/book-detail-actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BookCover } from '@/components/shared/book-cover';
import { Progress } from '@/components/ui/progress';
import { formatBytes, formatDate, formatReadingTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export default async function BookDetailPage({ params }: { params: { bookId: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const book = await getBookWithMeta(params.bookId).catch(() => null);
  if (!book) notFound();

  const [coverUrl, notes, bookmarks] = await Promise.all([
    getBookCoverUrl(book.id),
    listBookNotes(book.id),
    listBookBookmarks(book.id),
  ]);

  return (
    <div className="space-y-8">
      <Link
        href="/library"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Back to library
      </Link>

      <div className="grid gap-8 md:grid-cols-[220px_1fr]">
        <div>
          <BookCover seed={book.id} title={book.title} author={book.author} src={coverUrl} />
        </div>

        <div className="min-w-0 space-y-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{book.title}</h1>
            <p className="mt-1 text-muted-foreground">{book.author ?? 'Unknown author'}</p>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {book.files.map((file) => (
                <Badge key={file.id} variant="outline" className="uppercase">
                  {file.format} · {formatBytes(file.file_size_bytes)}
                </Badge>
              ))}
              {book.category ? <Badge variant="info">{book.category}</Badge> : null}
              <Badge variant="muted">source: {book.source.replace('_', ' ')}</Badge>
            </div>
          </div>

          {book.description ? (
            <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">{book.description}</p>
          ) : null}

          <BookDetailActions
            book={{
              id: book.id,
              title: book.title,
              author: book.author,
              category: book.category,
              description: book.description,
            }}
            files={book.files}
            ingestion={book.ingestion}
            chunkCount={book.chunk_count}
          />

          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Status</p>
                <p className="mt-1 font-semibold capitalize">{book.progress?.status?.replace('_', ' ') ?? 'Not started'}</p>
                {book.progress?.status === 'reading' ? (
                  <>
                    <Progress value={book.progress.progress_percent} className="mt-2 h-1.5" />
                    <p className="mt-1 text-xs text-muted-foreground">
                      {Math.round(book.progress.progress_percent)}% complete
                    </p>
                  </>
                ) : null}
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Reading time</p>
                <p className="mt-1 font-semibold">{formatReadingTime(book.progress?.total_reading_seconds ?? 0)}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {book.progress?.last_read_at ? `Last read ${formatDate(book.progress.last_read_at)}` : 'Not opened yet'}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Pages</p>
                <p className="mt-1 font-semibold">{book.page_count ?? '—'}</p>
                <p className="mt-1 text-xs text-muted-foreground">Added {formatDate(book.created_at)}</p>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <NotebookPen className="h-4 w-4" /> Notes & highlights ({notes.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {notes.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No notes yet. Highlight text or write notes while reading and they will be collected here.
              </p>
            ) : (
              notes.map((note) => (
                <div key={note.id} className="rounded-lg border bg-secondary/30 p-3">
                  {note.highlight_text ? (
                    <p className="mb-1.5 border-l-2 border-primary pl-2 text-sm italic text-muted-foreground">
                      “{note.highlight_text}”
                    </p>
                  ) : null}
                  <p className="text-sm">{note.content}</p>
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    {note.location_label ?? (note.page_number ? `p. ${note.page_number}` : '')} · {formatDate(note.created_at)}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <BookmarkIcon className="h-4 w-4" /> Bookmarks ({bookmarks.length})
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {bookmarks.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No bookmarks yet. Place bookmarks from the reader toolbar.
              </p>
            ) : (
              bookmarks.map((bookmark) => (
                <div key={bookmark.id} className="flex items-center justify-between rounded-lg border bg-secondary/30 px-3 py-2">
                  <span className="truncate text-sm font-medium">{bookmark.label}</span>
                  <span className="text-xs text-muted-foreground">
                    {bookmark.page_number ? `p. ${bookmark.page_number}` : bookmark.chapter_title ?? ''}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
