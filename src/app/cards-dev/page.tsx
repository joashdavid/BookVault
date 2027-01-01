'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { BookCover } from '@/components/shared/book-cover';
import { CurrentlyReadingCard } from '@/components/dashboard/currently-reading-card';
import { formatReadingTime } from '@/lib/utils';

/**
 * QA HARNESS — development-only card layout test bench (no backend needed).
 *
 * Section "current" replays the markup that shipped before the mobile
 * responsiveness fix (implicit grid track + nowrap title = page-wide
 * horizontal overflow at phone widths). Section "fixed" renders the REAL
 * production `CurrentlyReadingCard` with the same fixture data, so the E2E
 * suite can prove the fix at device sizes and guard against regressions.
 *
 * Query params:
 *   ?only=current|fixed   render a single section (used by the E2E suite)
 *
 * Not linked from navigation; production pages are unaffected.
 */

const LONG_TITLE =
  'Semen Retention Miracle Secrets of Sexual Energy Transmutation for Wealth, Health, Sex and Longevity (Cultivating Male Sexual Energy)';
const MEDIUM_TITLE = 'The Divine Comedy of Dante Alighieri: Volume 1 Inferno';
const PRAY_TITLE = 'Prayer that makes demands & break curses';

const FIXTURES = [
  {
    id: 'fix-0001',
    title: LONG_TITLE,
    author: 'Joseph Peterson',
    percent: 0,
    seconds: 300,
    ago: '4 day ago',
  },
  {
    id: 'fix-0002',
    title: 'No More Mr. Nice Guy!',
    author: 'Robert A. Glover',
    percent: 5,
    seconds: 3840,
    ago: '6h ago',
  },
  {
    id: 'fix-0003',
    title: PRAY_TITLE,
    author: 'John Paul Jackson',
    percent: 15,
    seconds: 720,
    ago: '2 day ago',
  },
  {
    id: 'fix-0004',
    title: MEDIUM_TITLE,
    author: 'Dante Alighieri · Henry Wadsworth Longfellow (Translator)',
    percent: 0,
    seconds: 0,
    ago: '13 day ago',
  },
  {
    id: 'fix-0005',
    title: 'Iron Gold (Red Rising #4)',
    author: 'Pierce Brown',
    percent: 42,
    seconds: 9360,
    ago: '3 day ago',
  },
] as const;

type Fixture = (typeof FIXTURES)[number];

/** EXACT copy of the pre-fix markup that lived on /currently-reading. */
function LegacyCard({ book }: { book: Fixture }) {
  return (
    <Link
      href="/cards-dev"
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
            <Badge variant="outline" className="px-1.5 py-0 text-[10px] uppercase">
              PDF
            </Badge>
          </div>
        </div>
        <div className="mt-auto space-y-1.5 pt-2">
          <Progress value={book.percent} className="h-1.5" />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {book.percent}% · {formatReadingTime(book.seconds)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" /> {book.ago}
            </span>
          </div>
        </div>
      </div>
    </Link>
  );
}

export default function CardsDevPage() {
  // Read after mount — no window during SSR, avoids hydration mismatches.
  const [only, setOnly] = useState<string | null>(null);
  useEffect(() => {
    setOnly(new URLSearchParams(window.location.search).get('only'));
  }, []);

  const showCurrent = useMemo(() => only !== 'fixed', [only]);
  const showFixed = useMemo(() => only !== 'current', [only]);

  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur">
        <span className="text-sm font-semibold">Card layout QA bench</span>
        <span className="text-xs text-muted-foreground">legacy vs production card · fixture data</span>
      </header>
      {/* Same geometry as the production page container. */}
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-8">
        {showCurrent ? (
          <section data-testid="harness-current">
            <h1 className="mb-1 text-xl font-semibold tracking-tight">Legacy markup (pre-fix)</h1>
            <p className="mb-4 text-sm text-muted-foreground">
              Implicit grid track — reproduces the mobile horizontal overflow.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {FIXTURES.map((book) => (
                <div key={book.id} data-testid={`harness-card-${book.id}`}>
                  <LegacyCard book={book} />
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {showFixed ? (
          <section data-testid="harness-fixed" className={showCurrent ? 'mt-10' : undefined}>
            <h1 className="mb-1 text-xl font-semibold tracking-tight">Production card (fixed)</h1>
            <p className="mb-4 text-sm text-muted-foreground">
              Real <code>CurrentlyReadingCard</code> — clamped grid track, real covers.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {FIXTURES.map((book) => (
                <div key={book.id} data-testid={`harness-fixed-card-${book.id}`}>
                  <CurrentlyReadingCard
                    book={{
                      id: book.id,
                      title: book.title,
                      author: book.author,
                      category: null,
                      cover_path: null,
                      source: 'upload',
                      page_count: null,
                      created_at: new Date().toISOString(),
                      formats: ['pdf'],
                      file_size_bytes: 0,
                      status: 'reading',
                      progress_percent: book.percent,
                      last_read_at: new Date().toISOString(),
                      position: null,
                      total_reading_seconds: book.seconds,
                    }}
                  />
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </main>
    </div>
  );
}
