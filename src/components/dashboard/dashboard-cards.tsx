import Link from 'next/link';
import { Clock } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { AutoBookCover } from '@/components/shared/auto-book-cover';
import { Progress } from '@/components/ui/progress';
import { formatReadingTime } from '@/lib/utils';
import type { BookListItem } from '@/types';

export interface ReadingBookView extends BookListItem {
  total_reading_seconds: number;
}

/**
 * Shared dashboard cards, extracted from `/(dashboard)/dashboard/page.tsx` so
 * the /dashboard-dev QA bench renders the exact production components.
 *
 * Layout notes (mobile resilience) — same root cause as the Currently
 * Reading card fix: a grid item without `min-width: 0` keeps its automatic
 * content-based minimum size, so a `truncate` (nowrap) title inflates the
 * item's min-content width and pushes the card — and with it the whole page —
 * far past the phone viewport ("desktop layout on mobile"). Every card here
 * therefore carries `min-w-0` on the grid item itself and clamps its inner
 * flex children.
 */
export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  href,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: React.ComponentType<{ className?: string }>;
  href: string;
}) {
  return (
    <Link href={href} className="group block min-w-0" data-testid="stat-card">
      <Card className="transition-shadow group-hover:shadow-md">
        <CardContent className="p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 text-sm text-muted-foreground">{label}</span>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 break-words text-2xl font-semibold tracking-tight md:text-3xl">
            {value}
          </p>
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </CardContent>
      </Card>
    </Link>
  );
}

export function ContinueReadingCard({ book }: { book: ReadingBookView }) {
  return (
    <Link
      href={`/reader/${book.id}`}
      className="group flex min-w-0 gap-4 overflow-hidden rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md"
      data-testid="continue-reading-card"
    >
      <div className="w-16 shrink-0 sm:w-20">
        <AutoBookCover bookId={book.id} coverPath={book.cover_path} seed={book.id} title={book.title} author={book.author} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{book.title}</p>
          <p className="truncate text-xs text-muted-foreground">{book.author ?? 'Unknown author'}</p>
        </div>
        <div className="mt-2 space-y-1.5">
          <Progress value={book.progress_percent} className="h-1.5" />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{Math.round(book.progress_percent)}%</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {formatReadingTime(book.total_reading_seconds)}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

export function RecentBookCard({ book }: { book: BookListItem }) {
  return (
    <Link
      href={`/library/${book.id}`}
      className="group block min-w-0"
      data-testid="recent-book-card"
    >
      <div className="min-w-0 transition-transform group-hover:-translate-y-0.5">
        <AutoBookCover bookId={book.id} coverPath={book.cover_path} seed={book.id} title={book.title} author={book.author} />
      </div>
      <p className="mt-2 truncate text-sm font-medium">{book.title}</p>
      <p className="truncate text-xs text-muted-foreground">{book.author ?? 'Unknown author'}</p>
    </Link>
  );
}
