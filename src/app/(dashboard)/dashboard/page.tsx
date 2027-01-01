import Link from 'next/link';
import {
  BookMarked,
  BookOpenCheck,
  Clock,
  Library as LibraryIcon,
  Sparkles,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { AutoBookCover } from '@/components/shared/auto-book-cover';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { getDashboardData } from '@/services/stats.service';
import { requireUser } from '@/lib/api';
import { formatReadingTime, formatRelativeTime } from '@/lib/utils';
import type { BookListItem } from '@/types';

export const dynamic = 'force-dynamic';

function StatCard({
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
    <Link href={href} className="group block" data-testid="stat-card">
      <Card className="transition-shadow group-hover:shadow-md">
        <CardContent className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">{label}</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">{value}</p>
          {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
        </CardContent>
      </Card>
    </Link>
  );
}

function ContinueReadingCard({ book }: { book: ReadingBookView }) {
  return (
    <Link
      href={`/reader/${book.id}`}
      className="group flex min-w-0 gap-4 rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md"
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

interface ReadingBookView extends BookListItem {
  total_reading_seconds: number;
}

function RecentBookCard({ book }: { book: BookListItem }) {
  return (
    <Link
      href={`/library/${book.id}`}
      className="group block min-w-0"
      data-testid="recent-book-card"
    >
      <div className="transition-transform group-hover:-translate-y-0.5">
        <AutoBookCover bookId={book.id} coverPath={book.cover_path} seed={book.id} title={book.title} author={book.author} />
      </div>
      <p className="mt-2 truncate text-sm font-medium">{book.title}</p>
      <p className="truncate text-xs text-muted-foreground">{book.author ?? 'Unknown author'}</p>
    </Link>
  );
}

const ACTIVITY_ICONS = {
  import: LibraryIcon,
  completed: BookOpenCheck,
  reading: Clock,
  bookmark: BookMarked,
  note: Sparkles,
} as const;

export default async function DashboardPage() {
  const user = await requireUser();
  const data = await getDashboardData(user.id);
  const { stats } = data;

  return (
    <div className="space-y-8">
      <PageHeader
        title="Dashboard"
        description="Your reading life at a glance."
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4" data-testid="dashboard-stats">
        <StatCard
          label="Books in library"
          value={String(stats.total_books)}
          icon={LibraryIcon}
          href="/library"
        />
        <StatCard
          label="Currently reading"
          value={String(stats.currently_reading)}
          icon={BookOpenCheck}
          href="/currently-reading"
        />
        <StatCard
          label="Completed"
          value={String(stats.completed)}
          icon={BookMarked}
          href="/library"
        />
        <StatCard
          label="Reading hours"
          value={formatReadingTime(stats.total_reading_seconds)}
          icon={Clock}
          href="/statistics"
        />
      </div>

      <section className="animate-in slide-up">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Continue reading</h2>
          <Link href="/currently-reading" className="text-sm text-primary hover:underline">
            View all
          </Link>
        </div>
        {data.continueReading.length === 0 ? (
          <EmptyState
            icon={BookOpenCheck}
            title="Nothing in progress"
            description="Open a book from your library and your position will appear here automatically."
            action={{ label: 'Go to library', href: '/library' }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.continueReading.map((book) => (
              <ContinueReadingCard key={book.id} book={book} />
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-8 lg:grid-cols-5">
        <section className="lg:col-span-3 animate-in slide-up">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Recently added</h2>
            <Link href="/library" className="text-sm text-primary hover:underline">
              My library
            </Link>
          </div>
          {data.recentlyAdded.length === 0 ? (
            <EmptyState
              icon={LibraryIcon}
              title="Your library is empty"
              description="Upload a PDF or EPUB, or import a public-domain classic from Discover."
              action={{ label: 'Upload your first book', href: '/library' }}
            />
          ) : (
            <div className="grid grid-cols-3 gap-4 sm:grid-cols-4">
              {data.recentlyAdded.slice(0, 8).map((book) => (
                <RecentBookCard key={book.id} book={book} />
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-2 animate-in slide-up">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Recent activity</h2>
          </div>
          <Card>
            <CardContent className="p-4">
              {data.activity.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Activity will appear here as you read, bookmark and take notes.
                </p>
              ) : (
                <ol className="space-y-3" data-testid="activity-feed">
                  {data.activity.map((item, index) => {
                    const Icon = ACTIVITY_ICONS[item.type];
                    return (
                      <li key={`${item.book_id}-${item.at}-${index}`} className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary">
                          <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm">
                            <Link
                              href={`/library/${item.book_id}`}
                              className="font-medium hover:underline"
                            >
                              {item.book_title}
                            </Link>
                            <span className="text-muted-foreground"> — {item.detail}</span>
                          </p>
                          <p className="text-xs text-muted-foreground">{formatRelativeTime(item.at)}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>
        </section>
      </div>

      <section className="animate-in slide-up">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold tracking-tight">Favourite collections</h2>
          <Link href="/collections" className="text-sm text-primary hover:underline">
            All collections
          </Link>
        </div>
        {data.favoriteCollections.length === 0 ? (
          <EmptyState
            icon={LibraryIcon}
            title="No favourite collections yet"
            description="Group books into collections like Psychology, Fiction or Business, and star the ones you reach for most."
            action={{ label: 'Create a collection', href: '/collections' }}
          />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.favoriteCollections.map((collection) => (
              <Link
                key={collection.id}
                href="/collections"
                className="group min-w-0 rounded-xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
              >
                <div className="flex items-center justify-between">
                  <p className="truncate font-semibold">{collection.name}</p>
                  <Badge variant="muted">{collection.book_count} books</Badge>
                </div>
                {collection.description ? (
                  <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">
                    {collection.description}
                  </p>
                ) : null}
                <div className="mt-3 flex gap-1.5">
                  {collection.sample_books.slice(0, 4).map((book) => (
                    <div key={book.id} className="w-8">
                      <AutoBookCover bookId={book.id} coverPath={book.cover_path} seed={book.id} title={book.title} className="shadow-sm" />
                    </div>
                  ))}
                  {collection.book_count > 4 ? (
                    <span className="flex h-[calc(100%)] items-center text-xs text-muted-foreground">
                      +{collection.book_count - 4}
                    </span>
                  ) : null}
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
