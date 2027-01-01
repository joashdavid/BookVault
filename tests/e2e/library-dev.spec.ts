import { test, expect, type Page, type Route } from '@playwright/test';
import {
  buildLibraryBenchBooks,
  BENCH_TOTAL,
  BENCH_COVERLESS_PDFS,
} from '../../src/app/library-dev/fixture';

/**
 * Library pagination + background cover backfill — /library-dev QA bench
 * (no backend needed).
 *
 * The bench renders the REAL LibraryView over a deterministic 218-book
 * catalogue; every network call is intercepted. This directly reproduces the
 * reported production scenario: 60 books shown, "Load more (158 remaining)",
 * with the cover backfill ("Generating covers for N books…") running in the
 * background.
 *
 * Bug under test: clicking Load More appended the next batch, but every
 * finished background cover triggered a full list refetch (offset 0) that
 * snapped the grid back to the first 60 books.
 *
 * Checkpoints:
 *   1. Load More appends and stays appended while covers generate
 *   2. Repeated Load More reaches all 218 books — no duplicates, no gaps
 *   3. Pagination works again after navigating away and returning
 */

const PAGE_SIZE = 60;

// 1×1 opaque GIF — enough for the real <img> to render through BookCover.
const COVER_DATA_URL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';

const BENCH_USER = {
  id: '00000000-0000-4000-8000-00000000b359',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'bench@bookvault.test',
  email_confirmed_at: '2026-01-01T00:00:00Z',
  phone: '',
  confirmed_at: '2026-01-01T00:00:00Z',
  last_sign_in_at: '2026-01-01T00:00:00Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  identities: [],
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

/** CORS helpers for the cross-origin (localhost:54321) Supabase mock. */
function corsHeaders(route: Route) {
  const requested =
    route.request().headers()['access-control-request-headers'] ?? 'authorization, apikey, content-type, x-supabase-api-version';
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS,HEAD,PUT,DELETE',
    'access-control-allow-headers': requested,
  };
}

/**
 * @supabase/ssr createBrowserClient stores the session in a cookie named
 * `sb-<host-first-label>-auth-token` (localhost → sb-localhost-auth-token)
 * holding URL-encoded JSON (no base64 unless cookieEncoding is set).
 */
function seedBenchSession(page: Page) {
  return page.addInitScript((user) => {
    const session = {
      access_token: 'bench-access-token',
      refresh_token: 'bench-refresh-token',
      token_type: 'bearer',
      expires_in: 3600 * 24,
      expires_at: Math.floor(Date.now() / 1000) + 3600 * 24,
      user,
    };
    document.cookie = `sb-localhost-auth-token=${encodeURIComponent(
      JSON.stringify(session)
    )}; path=/; samesite=lax`;
  }, BENCH_USER);
}

async function interceptBench(page: Page) {
  const books = buildLibraryBenchBooks();

  // 0) Mock Supabase auth + storage (dev URL from playwright.config.ts:
  //    NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321). Cross-origin → CORS.
  await page.route('**/localhost:54321/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders(route) });
      return;
    }
    if (url.pathname.startsWith('/auth/v1/user')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders(route),
        body: JSON.stringify(BENCH_USER),
      });
      return;
    }
    if (url.pathname.startsWith('/storage/v1/object/')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: corsHeaders(route),
        body: JSON.stringify({ Key: 'bench/registered.jpg' }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: corsHeaders(route),
      body: '{}',
    });
  });

  // 1) Books list API — paginated slice of the bench catalogue.
  await page.route('**/api/books**', async (route) => {
    const url = new URL(route.request().url());
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const limit = Math.max(1, Number(url.searchParams.get('limit') ?? PAGE_SIZE));
    const slice = books.slice(offset, offset + limit);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { books: slice, total: BENCH_TOTAL } }),
    });
  });

  // 2) PDF file URL for the background cover backfill.
  await page.route('**/api/books/*/file', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { url: '/test-fixtures/stress-220.pdf' } }),
    })
  );

  // 3) Cover GET (signed URL for <img>) + POST (register backfilled cover).
  await page.route('**/api/books/*/cover', async (route) => {
    if (route.request().method() === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { coverPath: 'bench/registered.jpg' } }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { url: COVER_DATA_URL } }),
    });
  });
}

async function collectedBookIds(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-book-id]')).map((el) =>
      el.getAttribute('data-book-id') ?? ''
    )
  );
}

test.describe('Checkpoint 1 — Load More survives background covers', () => {
  test('appended books stay appended while covers generate (no reset to 60)', async ({ page }) => {
    await interceptBench(page);
    await seedBenchSession(page);
    await page.goto('/library-dev');

    await expect(page.getByTestId('book-grid')).toBeVisible();
    await expect(page.getByTestId('book-card')).toHaveCount(PAGE_SIZE);
    await expect(page.getByTestId('library-load-more')).toContainText('158 remaining');

    // Expand to two pages.
    await page.getByTestId('library-load-more').click();
    await expect(page.getByTestId('book-card')).toHaveCount(2 * PAGE_SIZE);
    await expect(page.getByTestId('library-load-more')).toContainText('98 remaining');

    // The backfill renders page 1 of every coverless PDF through the real
    // pipeline (file URL → pdfjs render → storage upload → registration) and
    // the finished covers appear in the grid without any reload.
    const coverImages = page.locator('[data-testid="book-card"] img[alt^="Cover of"]');
    await expect(coverImages).toHaveCount(BENCH_COVERLESS_PDFS, { timeout: 90_000 });

    // THE REGRESSION: with the old full-refetch-on-cover callback the grid
    // snapped back to the first 60 books as soon as a cover landed.
    await expect(page.getByTestId('book-card')).toHaveCount(2 * PAGE_SIZE);
    await expect(page.getByTestId('library-load-more')).toContainText('98 remaining');

    // Every displayed book is unique.
    const ids = await collectedBookIds(page);
    expect(ids.length).toBe(2 * PAGE_SIZE);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test('previously displayed books keep their covers after the grid updates', async ({ page }) => {
    await interceptBench(page);
    await seedBenchSession(page);
    await page.goto('/library-dev');
    await expect(page.getByTestId('book-card')).toHaveCount(PAGE_SIZE);

    const coverImages = page.locator('[data-testid="book-card"] img[alt^="Cover of"]');
    await expect(coverImages).toHaveCount(BENCH_COVERLESS_PDFS, { timeout: 90_000 });

    // Covers belong to the first three (coverless PDF) books of page 1.
    const coveredIds = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-book-id]'))
        .filter((el) => el.querySelector('img[alt^="Cover of"]'))
        .map((el) => el.getAttribute('data-book-id'))
    );
    expect(coveredIds.sort()).toEqual(
      ['00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003']
    );
  });
});

test.describe('Checkpoint 2 — the whole library', () => {
  test('repeated Load More reaches all 218 books without duplicates or gaps', async ({ page }) => {
    await interceptBench(page);
    await seedBenchSession(page);
    await page.goto('/library-dev');

    const loadMore = page.getByTestId('library-load-more');
    await expect(page.getByTestId('book-card')).toHaveCount(PAGE_SIZE);
    await expect(loadMore).toContainText('158 remaining');

    await loadMore.click();
    await expect(page.getByTestId('book-card')).toHaveCount(120);
    await expect(loadMore).toContainText('98 remaining');

    await loadMore.click();
    await expect(page.getByTestId('book-card')).toHaveCount(180);
    await expect(loadMore).toContainText('38 remaining');

    await loadMore.click();
    await expect(page.getByTestId('book-card')).toHaveCount(BENCH_TOTAL);
    await expect(loadMore).toBeHidden();

    // 218 cards, all unique — every book of the library is present exactly once.
    const ids = await collectedBookIds(page);
    expect(ids.length).toBe(BENCH_TOTAL);
    expect(new Set(ids).size).toBe(BENCH_TOTAL);

    // Background covers still complete while paging.
    const coverImages = page.locator('[data-testid="book-card"] img[alt^="Cover of"]');
    await expect(coverImages).toHaveCount(BENCH_COVERLESS_PDFS, { timeout: 90_000 });
    await expect(page.getByTestId('book-card')).toHaveCount(BENCH_TOTAL);
  });
});

test.describe('Checkpoint 3 — revisit', () => {
  test('pagination works again after navigating away and returning', async ({ page }) => {
    await interceptBench(page);
    await seedBenchSession(page);

    await page.goto('/library-dev');
    await expect(page.getByTestId('book-card')).toHaveCount(PAGE_SIZE);
    await page.getByTestId('library-load-more').click();
    await expect(page.getByTestId('book-card')).toHaveCount(120);

    // Full remount (fresh client state, like navigating away and returning).
    await page.goto('/library-dev');
    await expect(page.getByTestId('book-card')).toHaveCount(PAGE_SIZE);
    await page.getByTestId('library-load-more').click();
    await expect(page.getByTestId('book-card')).toHaveCount(120);
    await expect(page.getByTestId('library-load-more')).toContainText('98 remaining');
  });
});
