import { test, expect, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';

/**
 * Mobile responsiveness verification for the AUTHENTICATED pages —
 * /dashboard and /discover — against the REAL dev server with a mock
 * Supabase backend (tests/e2e/mock-supabase-server.mjs) and a mocked
 * discovery search API.
 *
 * The spec asserts: no horizontal page overflow, no clipped sections,
 * sensible stacking, and captures screenshots for visual review.
 */

const AUTH_COOKIE = 'sb-localhost-auth-token'; // sb-<hostname.split('.')[0]>-auth-token

const SESSION = {
  access_token: 'mock-access-token',
  refresh_token: 'mock-refresh-token',
  token_type: 'bearer',
  expires_in: 60 * 60 * 24 * 365,
  expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365,
  user: { id: '00000000-0000-4000-8000-0000000000aa', email: 'qa@bookvault.test', user_metadata: { display_name: 'QA Reader' } },
};

// @supabase/ssr reads either plain JSON or "base64-" + base64url(JSON).
const encodeCookieValue = (value: string) => `base64-${Buffer.from(value).toString('base64url')}`;

const DISCOVER_RESULTS = {
  data: {
    warnings: ['Project Gutenberg is unavailable right now.'],
    results: [
      {
        source: 'gutenberg', source_id: 'g-1', title: 'Crime and Punishment',
        authors: ['Fyodor Dostoevsky'], description: 'A novel in six parts with an epilogue. Raskolnikov, a destitute former student in St. Petersburg, formulates a theory and acts on it.',
        cover_url: null, published_date: '1866', publisher: null, isbn: null, language: 'en',
        page_count: 545, downloads: { epub: 'https://example.org/cp.epub' }, is_downloadable: true, ebook_available: true,
        links: { preview_url: 'https://www.gutenberg.org/ebooks/2554', web_url: 'https://www.gutenberg.org/ebooks/2554' },
      },
      {
        source: 'google_books', source_id: 'gb-1', title: 'Encyclopedia of Crime and Justice',
        authors: ['Joshua Dressler'], description: 'Reference work covering the field of criminal justice with over 200 entries.',
        cover_url: null, published_date: '2001', publisher: 'Macmillan', isbn: '0028647108', language: 'en',
        page_count: 2000, downloads: {}, is_downloadable: false, ebook_available: false,
        links: { preview_url: 'https://books.google.com/books?id=x', web_url: 'https://books.google.com/books?id=x' },
      },
      {
        source: 'open_library', source_id: 'ol-1', title: 'Putting Crime in Its Place',
        authors: ['David Weisburd', 'Elizabeth Groff'], description: 'Units of analysis in geographic criminology with empirical case studies.',
        cover_url: null, published_date: '2004', publisher: 'Springer', isbn: null, language: 'en',
        page_count: 246, downloads: {}, is_downloadable: false, ebook_available: false,
        links: { preview_url: 'https://openlibrary.org/works/ol-1', borrow_url: 'https://openlibrary.org/borrow/ol-1' },
      },
      {
        source: 'google_books', source_id: 'gb-2', title: 'The Criminal & the Community',
        authors: ['James Devon'], description: null,
        cover_url: null, published_date: '1912', publisher: null, isbn: null, language: 'en',
        page_count: 512, downloads: {}, is_downloadable: false, ebook_available: false,
        links: { web_url: 'https://books.google.com/books?id=y' },
      },
      {
        source: 'open_library', source_id: 'ol-2', title: 'State Crimes',
        authors: ['Mark Findlay'], description: 'Against the state as criminological subject.',
        cover_url: null, published_date: '2008', publisher: 'Prentice Hall', isbn: null, language: 'en',
        page_count: 361, downloads: {}, is_downloadable: false, ebook_available: false,
        links: { borrow_url: 'https://openlibrary.org/borrow/ol-2' },
      },
      {
        source: 'google_books', source_id: 'gb-3', title: 'The Criminal Brain',
        authors: ['Nicole Rafter'], description: 'Understandings of the biological roots of bad behavior.',
        cover_url: null, published_date: '2008', publisher: 'NYU Press', isbn: null, language: 'en',
        page_count: 336, downloads: {}, is_downloadable: false, ebook_available: true,
        links: { preview_url: 'https://books.google.com/books?id=z' },
      },
    ],
  },
};

test.beforeAll(async () => {
  // Start the mock Supabase on 54321 unless another worker already did.
  await new Promise<void>((resolve) => {
    const child = spawn(process.execPath, ['tests/e2e/mock-supabase-server.mjs'], {
      stdio: 'inherit',
      detached: false,
    });
    child.on('error', () => resolve()); // spawn failure → assume running
    child.on('close', () => resolve());
    // Give the server a moment to bind; EADDRINUSE in the child is tolerated.
    setTimeout(resolve, 700);
  });
});

test.beforeEach(async ({ context }) => {
  await context.addCookies([
    {
      name: AUTH_COOKIE,
      value: encodeCookieValue(JSON.stringify(SESSION)),
      domain: '127.0.0.1',
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
});

async function audit(page: Page, label: string) {
  const data = await page.evaluate(() => {
    const doc = document.documentElement;
    const wide = Array.from(document.querySelectorAll('body *'))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.right > window.innerWidth + 1 && r.width > 24 && !el.closest('[data-testid="pdf-viewer"]');
      })
      .slice(0, 12)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        testid: el.getAttribute('data-testid'),
        cls: String(el.className).slice(0, 60),
        right: Math.round(el.getBoundingClientRect().right),
        width: Math.round(el.getBoundingClientRect().width),
      }));
    return {
      innerWidth: window.innerWidth,
      docScrollWidth: doc.scrollWidth,
      pageOverflowX: doc.scrollWidth - window.innerWidth,
      overflowingElements: wide,
    };
  });
  console.log(`\n===== ${label} =====`);
  console.log(JSON.stringify(data, null, 2));
  return data;
}

test.describe('mobile — dashboard', () => {
  test('390px: renders mobile layout without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/dashboard');
    await expect(page.locator('[data-testid="dashboard-stats"]')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(600);
    const data = await audit(page, 'dashboard @390');
    await page.screenshot({ path: 'test-results/mobile-dashboard.png', fullPage: true });

    expect(data.pageOverflowX).toBeLessThanOrEqual(1);
    // Stats stack 2-up on mobile.
    const statBoxes = await page.locator('[data-testid="stat-card"]').evaluateAll((cards) =>
      cards.map((card) => card.getBoundingClientRect())
    );
    expect(statBoxes.length).toBe(4);
    expect(statBoxes[0].x).toBeLessThan(statBoxes[1].x);
    expect(statBoxes[0].y).toBeCloseTo(statBoxes[1].y, -1); // same row
    expect(statBoxes[2].y).toBeGreaterThan(statBoxes[0].y); // second row
  });

  test('430px: renders without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 430, height: 932 });
    await page.goto('/dashboard');
    await expect(page.locator('[data-testid="dashboard-stats"]')).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(400);
    const data = await audit(page, 'dashboard @430');
    await page.screenshot({ path: 'test-results/mobile-dashboard-430.png', fullPage: true });
    expect(data.pageOverflowX).toBeLessThanOrEqual(1);
  });
});

test.describe('mobile — discover', () => {
  test('390px: search form stacks and result cards fit', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/discover?**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DISCOVER_RESULTS) });
    });

    await page.goto('/discover');
    await expect(page.locator('[data-testid="discover-search"]')).toBeVisible({ timeout: 30_000 });

    // Empty state screenshot.
    await page.screenshot({ path: 'test-results/mobile-discover-empty.png', fullPage: false });

    await page.locator('[data-testid="discover-search-input"]').fill('crime');
    await page.locator('[data-testid="discover-search-button"]').click();
    await expect(page.locator('[data-testid="discover-results"]').locator('[data-testid="discover-result-card"]').first())
      .toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);

    const data = await audit(page, 'discover results @390');
    await page.screenshot({ path: 'test-results/mobile-discover-results.png', fullPage: true });

    expect(data.pageOverflowX).toBeLessThanOrEqual(1);

    // Every result card stays inside the viewport.
    const cards = await page.locator('[data-testid="discover-result-card"]').evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect())
    );
    expect(cards.length).toBeGreaterThanOrEqual(5);
    for (const box of cards) {
      expect(box.left).toBeGreaterThanOrEqual(-1);
      expect(box.right).toBeLessThanOrEqual(391);
    }

    // Search controls are reachable without horizontal scrolling.
    const input = await page.locator('[data-testid="discover-search-input"]').boundingBox();
    const button = await page.locator('[data-testid="discover-search-button"]').boundingBox();
    expect(input?.x).toBeGreaterThanOrEqual(0);
    expect((button?.x ?? 0) + (button?.width ?? 0)).toBeLessThanOrEqual(391);
  });

  test('430px: result cards fit', async ({ page }) => {
    await page.setViewportSize({ width: 430, height: 932 });
    await page.route('**/api/discover?**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DISCOVER_RESULTS) });
    });
    await page.goto('/discover');
    await expect(page.locator('[data-testid="discover-search"]')).toBeVisible({ timeout: 30_000 });
    await page.locator('[data-testid="discover-search-input"]').fill('crime');
    await page.locator('[data-testid="discover-search-button"]').click();
    await expect(page.locator('[data-testid="discover-result-card"]').first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(400);
    const data = await audit(page, 'discover results @430');
    await page.screenshot({ path: 'test-results/mobile-discover-results-430.png', fullPage: true });
    expect(data.pageOverflowX).toBeLessThanOrEqual(1);
  });
});
