import Link from 'next/link';
import { BookOpenCheck, Clock } from 'lucide-react';
import { listCurrentlyReading } from '@/services/progress.service';
import { requirePageUser } from '@/lib/auth';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { BookCover } from '@/components/shared/book-cover';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { formatReadingTime, formatRelativeTime } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Currently Reading' };

export default async function CurrentlyReadingPage() {
  const user = await requirePageUser();
  const books = await listCurrentlyReading(48);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Currently Reading"
        description="Every book you have open — progress and last read time are saved automatically."
      />

      {books.length === 0 ? (
        <EmptyState
          icon={BookOpenCheck}
          title="Nothing in progress"
          description="Open any book from your library. BookVault remembers the exact page or chapter and offers it here."
          action={{ label: 'Browse the library', href: '/library' }}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="currently-reading-grid">
          {books.map((book) => (
            <Link
              key={book.id}
              href={`/reader/${book.id}`}
              className="group flex gap-4 rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md"
            >
              <div className="w-16 shrink-0 sm:w-20">
                <BookCover seed={book.id} title={book.title} author={book.author} />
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
          ))}
        </div>
      )}
    </div>
  );
}
