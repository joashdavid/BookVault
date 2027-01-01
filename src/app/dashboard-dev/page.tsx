'use client';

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
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/shared/page-header';
import {
  ContinueReadingCard,
  RecentBookCard,
  StatCard,
} from '@/components/dashboard/dashboard-cards';
import { AppShell } from '@/components/dashboard/app-shell';
import { formatReadingTime, formatRelativeTime } from '@/lib/utils';
import {
  ACTIVITY,
  CONTINUE_READING,
  FAVORITE_COLLECTIONS,
  RECENTLY_ADDED,
  STATS,
} from './fixture';

/**
 * QA HARNESS — development-only dashboard layout bench (no backend needed).
 *
 * Renders the production `AppShell` plus the exact section markup of
 * `/(dashboard)/dashboard/page.tsx` with fixture data replayed from the
 * user's "dashboard not responsive in mobile view" report (long titles
 * included). The E2E suite uses it to prove the dashboard stays inside the
 * phone viewport and to guard against regressions of the `min-w-0` root-cause
 * fix.
 *
 * Query params:
 *   ?shell=0   render without the AppShell chrome (raw page container)
 *
 * Not linked from navigation; production pages are unaffected.
 */

const ACTIVITY_ICONS = {
  import: LibraryIcon,
  completed: BookOpenCheck,
  reading: Clock,
  bookmark: BookMarked,
  note: Sparkles,
} as const;

export default function DashboardDevPage() {
  const stats = STATS;

  return (
    <AppShell email="bench@bookvault.test" displayName="QA Bench">
      <div className="space-y-8" data-testid="dashboard-bench">
        <PageHeader
          title="Dashboard"
          description="Your reading life at a glance."
        />

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4" data-testid="dashboard-stats">
          <StatCard
            label="Books in library"
            value={String(stats.total_books)}
            icon={LibraryIcon}
            href="/dashboard-dev"
          />
          <StatCard
            label="Currently reading"
            value={String(stats.currently_reading)}
            icon={BookOpenCheck}
            href="/dashboard-dev"
          />
          <StatCard
            label="Completed"
            value={String(stats.completed)}
            icon={BookMarked}
            href="/dashboard-dev"
          />
          <StatCard
            label="Reading hours"
            value={formatReadingTime(stats.total_reading_seconds)}
            icon={Clock}
            href="/dashboard-dev"
          />
        </div>

        <section className="animate-in slide-up" data-testid="section-continue">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Continue reading</h2>
            <Link href="/dashboard-dev" className="text-sm text-primary hover:underline">
              View all
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="continue-grid">
            {CONTINUE_READING.map((book) => (
              <ContinueReadingCard key={book.id} book={book} />
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-5">
          <section className="animate-in slide-up lg:col-span-3" data-testid="section-recent">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold tracking-tight">Recently added</h2>
              <Link href="/dashboard-dev" className="text-sm text-primary hover:underline">
                My library
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" data-testid="recent-grid">
              {RECENTLY_ADDED.map((book) => (
                <RecentBookCard key={book.id} book={book} />
              ))}
            </div>
          </section>

          <section className="animate-in slide-up lg:col-span-2" data-testid="section-activity">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold tracking-tight">Recent activity</h2>
            </div>
            <Card>
              <CardContent className="p-4">
                <ol className="space-y-3" data-testid="activity-feed">
                  {ACTIVITY.map((item, index) => {
                    const Icon = ACTIVITY_ICONS[item.type];
                    return (
                      <li key={`${item.book_id}-${item.at}-${index}`} className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary">
                          <Icon className="h-3.5 w-3.5 text-muted-foreground" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm">
                            <Link href="/dashboard-dev" className="font-medium hover:underline">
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
              </CardContent>
            </Card>
          </section>
        </div>

        <section className="animate-in slide-up" data-testid="section-collections">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-semibold tracking-tight">Favourite collections</h2>
            <Link href="/dashboard-dev" className="text-sm text-primary hover:underline">
              All collections
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="collections-grid">
            {FAVORITE_COLLECTIONS.map((collection) => (
              <Link
                key={collection.id}
                href="/dashboard-dev"
                className="group min-w-0 rounded-xl border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate font-semibold">{collection.name}</p>
                  <Badge variant="muted" className="shrink-0">{collection.book_count} books</Badge>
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
        </section>
      </div>
    </AppShell>
  );
}
