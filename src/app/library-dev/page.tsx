import { LibraryView } from '@/components/library/library-view';
import { buildLibraryBenchBooks, BENCH_PAGE_SIZE, BENCH_TOTAL, BENCH_USER_ID } from './fixture';

export const metadata = { title: 'Library QA bench' };

/**
 * QA HARNESS — development-only library pagination bench (no backend needed).
 *
 * Renders the REAL LibraryView (search, filters, Load More pagination and the
 * background cover backfill) over a deterministic 218-book catalogue. All
 * network calls are fulfilled by tests/e2e/library-dev.spec.ts:
 *   - GET /api/books            → paginated slices of the bench catalogue
 *   - GET /api/books/:id/file   → the bundled stress PDF fixture
 *   - GET/POST …/:id/cover      → cover registration / signed URL
 *   - localhost:54321 (auth + storage) → mock Supabase session & upload
 *
 * Without the spec intercepts, Load More would fail with a toast — this page
 * is a test harness only, not linked from navigation; production pages are
 * unaffected.
 */
export default function LibraryDevPage() {
  return (
    <div className="min-h-dvh bg-background p-6">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Library pagination QA bench</h1>
        <p className="text-sm text-muted-foreground">
          Real LibraryView over a mock {BENCH_TOTAL}-book catalogue — driven by
          tests/e2e/library-dev.spec.ts.
        </p>
      </header>
      <LibraryView
        initialBooks={buildLibraryBenchBooks().slice(0, BENCH_PAGE_SIZE)}
        initialTotal={BENCH_TOTAL}
        genres={['Fiction', 'Philosophy']}
        aiConfigured={false}
        userId={BENCH_USER_ID}
      />
    </div>
  );
}
