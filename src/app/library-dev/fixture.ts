import type { BookListItem } from '@/types';

/**
 * QA HARNESS — deterministic 218-book catalogue for the /library-dev bench.
 *
 * Shared by the bench page (server-rendered first page) and
 * tests/e2e/library-dev.spec.ts (mock /api/books responses), so both sides
 * agree on the exact book ids. Mirrors the reported production state:
 * 218 books, 60 shown initially, "Load more (158 remaining)".
 *
 * The first three books are coverless PDFs — they exercise the background
 * cover backfill while pagination happens. Everything else is EPUB so the
 * backfill queue stays exactly those three.
 */

export const BENCH_TOTAL = 218;
export const BENCH_PAGE_SIZE = 60;
export const BENCH_COVERLESS_PDFS = 3;
export const BENCH_USER_ID = '00000000-0000-4000-8000-00000000b359';

export function benchBookId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

export function buildLibraryBenchBooks(): BookListItem[] {
  return Array.from({ length: BENCH_TOTAL }, (_, i) => {
    const index = i + 1;
    const isCoverlessPdf = i < BENCH_COVERLESS_PDFS;
    return {
      id: benchBookId(index),
      title: `Bench Book ${index}`,
      author: 'QA Bench Author',
      category: 'Fiction',
      cover_path: null,
      source: 'upload',
      page_count: null,
      // Deterministic descending "recently added" order.
      created_at: new Date(Date.UTC(2026, 0, 1) - i * 86_400_000).toISOString(),
      formats: isCoverlessPdf ? ['pdf'] : ['epub'],
      file_size_bytes: 1_048_576,
      status: 'not_started',
      progress_percent: 0,
      last_read_at: null,
    } satisfies BookListItem;
  });
}
