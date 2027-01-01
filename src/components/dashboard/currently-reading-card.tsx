'use client';

import Link from 'next/link';
import { Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { AutoBookCover } from '@/components/shared/auto-book-cover';
import { formatReadingTime, formatRelativeTime } from '@/lib/utils';
import type { ReadingBook } from '@/services/progress.service';

/**
 * Row card for the Currently Reading page.
 *
 * Layout notes (mobile resilience):
 *   - The card is a flex row that lives inside a `minmax(0, 1fr)` grid track
 *     (the page grid sets `grid-cols-1` on mobile). Long single-line titles
 *     therefore can never inflate the track and push the page wider than the
 *     viewport — the root cause of the "desktop layout on mobile" report.
 *   - Renders the book's real cover (PDF first page / attached image) through
 *     `AutoBookCover`; falls back to the gradient placeholder.
 */
export function CurrentlyReadingCard({ book }: { book: ReadingBook }) {
  return (
    <Link
      href={`/reader/${book.id}`}
      className="group flex min-w-0 gap-4 overflow-hidden rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md"
      data-testid="currently-reading-card"
    >
      <div className="w-16 shrink-0 sm:w-20">
        <AutoBookCover bookId={book.id} coverPath={book.cover_path} seed={book.id} title={book.title} author={book.author} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{book.title}</p>
          <p className="truncate text-xs text-muted-foreground">{book.author ?? 'Unknown author'}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {book.formats.map((format) => (
              <Badge key={format} variant="outline" className="px-1.5 py-0 text-[10px] uppercase">
                {format}
              </Badge>
            ))}
          </div>
        </div>
        <div className="mt-auto space-y-1.5 pt-2">
          <Progress value={book.progress_percent} className="h-1.5" />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{Math.round(book.progress_percent)}% · {formatReadingTime(book.total_reading_seconds)}</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {formatRelativeTime(book.last_read_at)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}
