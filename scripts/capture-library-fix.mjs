// Capture verification screenshots of the Load More + cover backfill fix
// against the /library-dev QA bench (same intercepts as library-dev.spec.ts).
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:3000';
const OUT = '/home/z/my-project/BookVault/test-results/shots';
mkdirSync(OUT, { recursive: true });

const TOTAL = 218;
const PAGE_SIZE = 60;
const COVER_DATA_URL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///yH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==';

const ids = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const books = Array.from({ length: TOTAL }, (_, i) => ({
  id: ids(i + 1),
  title: `Bench Book ${i + 1}`,
  author: 'QA Bench Author',
  category: 'Fiction',
  cover_path: null,
  source: 'upload',
  page_count: null,
  created_at: new Date(Date.UTC(2026, 0, 1) - i * 86400000).toISOString(),
  formats: i < 3 ? ['pdf'] : ['epub'],
  file_size_bytes: 1048576,
  status: 'not_started',
  progress_percent: 0,
  last_read_at: null,
}));

const BENCH_USER = {
  id: '00000000-0000-4000-8000-00000000b359',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'bench@bookvault.test',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
};

async function intercept(page) {
  await page.route('**/localhost:54321/**', async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET,POST,OPTIONS,HEAD,PUT,DELETE',
      'access-control-allow-headers': req.headers()['access-control-request-headers'] ?? '*',
    };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    if (url.pathname.startsWith('/auth/v1/user'))
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(BENCH_USER) });
    if (url.pathname.startsWith('/storage/v1/object/'))
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ Key: 'bench/registered.jpg' }) });
    return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: '{}' });
  });

  await page.route('**/api/books**', async (route) => {
    const url = new URL(route.request().url());
    const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0));
    const limit = Math.max(1, Number(url.searchParams.get('limit') ?? PAGE_SIZE));
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { books: books.slice(offset, offset + limit), total: TOTAL } }),
    });
  });

  await page.route('**/api/books/*/file', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { url: '/test-fixtures/stress-220.pdf' } }),
    })
  );

  await page.route('**/api/books/*/cover', async (route) => {
    if (route.request().method() === 'POST')
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { coverPath: 'bench/registered.jpg' } }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { url: COVER_DATA_URL } }) });
  });
}

function seedSession(page) {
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

const browser = await chromium.launch();

// Desktop — Load More twice, covers land in the background, list must stay.
const desktop = await browser.newContext({ viewport: { width: 1366, height: 900 } });
const d = await desktop.newPage();
await intercept(d);
await seedSession(d);
await d.goto(`${BASE}/library-dev`);
await d.waitForSelector('[data-testid="book-card"]', { timeout: 30000 });
await d.waitForTimeout(400);
await d.screenshot({ path: `${OUT}/library-loadmore-before.png` });

await d.getByTestId('library-load-more').click();
await d.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 120);
// Wait until all 3 background covers have been generated and rendered.
await d.waitForFunction(
  () => document.querySelectorAll('[data-testid="book-card"] img[alt^="Cover of"]').length === 3,
  null,
  { timeout: 90000 }
);
await d.waitForTimeout(400);
const cardCount = await d.evaluate(() => document.querySelectorAll('[data-testid="book-card"]').length);
console.log('cards after covers landed:', cardCount); // must be 120, not 60
await d.screenshot({ path: `${OUT}/library-loadmore-after-covers.png` });

// Full library: keep loading until the button disappears.
while (await d.getByTestId('library-load-more').isVisible().catch(() => false)) {
  await d.getByTestId('library-load-more').click();
  await d.waitForTimeout(900);
}
const totalCards = await d.evaluate(() => document.querySelectorAll('[data-testid="book-card"]').length);
const uniqueIds = await d.evaluate(
  () => new Set(Array.from(document.querySelectorAll('[data-book-id]')).map((el) => el.getAttribute('data-book-id'))).size
);
console.log('total cards:', totalCards, 'unique ids:', uniqueIds); // 218 / 218
await d.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
await d.waitForTimeout(500);
await d.screenshot({ path: `${OUT}/library-full-218-bottom.png` });
await desktop.close();

// Mobile — same flow on Pixel 7.
const mobile = await browser.newContext({ viewport: { width: 412, height: 915 }, isMobile: true, hasTouch: true });
const m = await mobile.newPage();
await intercept(m);
await seedSession(m);
await m.goto(`${BASE}/library-dev`);
await m.waitForSelector('[data-testid="book-card"]', { timeout: 30000 });
await m.getByTestId('library-load-more').click();
await m.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 120);
await m.waitForFunction(
  () => document.querySelectorAll('[data-testid="book-card"] img[alt^="Cover of"]').length === 3,
  null,
  { timeout: 90000 }
);
await m.waitForTimeout(400);
console.log('mobile cards after covers landed:', await m.evaluate(() => document.querySelectorAll('[data-testid="book-card"]').length));
await m.screenshot({ path: `${OUT}/library-mobile-after-covers.png` });
await mobile.close();

await browser.close();
console.log('screenshots written to', OUT);
