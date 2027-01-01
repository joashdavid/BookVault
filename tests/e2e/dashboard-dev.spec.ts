import { test, expect } from '@playwright/test';

/**
 * Dashboard layout regression — /dashboard-dev QA bench (no backend needed).
 *
 * The bench renders the production `AppShell` plus the exact section markup of
 * /(dashboard)/dashboard with fixture data replayed from the user's
 * "dashboard not responsive in mobile view" report (121-char titles included).
 *
 * Root cause regression-guarded here (two propagation paths, same symptom as
 * the /currently-reading fix — a page rendered ~1117px wide inside a ~412px
 * phone, i.e. a zoomed-out desktop site):
 *   1. `div.grid.gap-8.lg:grid-cols-5` had no explicit mobile column template,
 *      so its implicit `auto` track sized to the widest min-content (the
 *      nowrap `truncate` titles of the Recent activity rows) and pushed the
 *      page past the viewport.
 *   2. The AppShell content column (`div.flex.flex-1.flex-col`) is a row-flex
 *      item whose automatic minimum is its content min-content; without
 *      `min-w-0` it refused to shrink below that width.
 *
 * Checkpoints:
 *   1. No horizontal page overflow at phone width
 *   2. Shell column capped at the viewport; long titles stay inside their cards
 *   3. Mobile grid templates collapse (stats 2, continue 1, recent 2, wrapper 1)
 *   4. Desktop templates unchanged (stats 4, continue 3, recent 4, wrapper 5)
 */

interface TrackCounts {
  stats: number;
  continueGrid: number;
  recent: number;
  wrapper: number;
}

/** Count computed grid columns; the helper lives fully inside the browser. */
async function readTrackCounts(page: import('@playwright/test').Page): Promise<TrackCounts> {
  return page.evaluate(() => {
    const trackCount = (el: Element | null) =>
      el
        ? getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length
        : 0;
    return {
      stats: trackCount(document.querySelector('[data-testid="dashboard-stats"]')),
      continueGrid: trackCount(document.querySelector('[data-testid="continue-grid"]')),
      recent: trackCount(document.querySelector('[data-testid="recent-grid"]')),
      wrapper: trackCount(
        document.querySelector('[data-testid="section-recent"]')?.parentElement ?? null
      ),
    };
  });
}

test.describe('Dashboard — mobile (Pixel 7)', () => {
  test('no horizontal page overflow at phone width', async ({ page }) => {
    await page.goto('/dashboard-dev');
    await expect(page.locator('[data-testid="dashboard-stats"]')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('shell column is capped at the viewport', async ({ page }) => {
    await page.goto('/dashboard-dev');
    const widths = await page.evaluate(() => {
      const viewport = document.documentElement.clientWidth;
      const main = document.querySelector('main[data-testid="page-container"]');
      const shellColumn = main?.parentElement;
      const bench = document.querySelector('[data-testid="dashboard-bench"]');
      return {
        viewport,
        main: main ? main.getBoundingClientRect().width : 0,
        shellColumn: shellColumn ? shellColumn.getBoundingClientRect().width : 0,
        bench: bench ? bench.getBoundingClientRect().width : 0,
      };
    });
    expect(widths.shellColumn).toBeLessThanOrEqual(widths.viewport + 1);
    expect(widths.main).toBeLessThanOrEqual(widths.viewport + 1);
    expect(widths.bench).toBeLessThanOrEqual(widths.viewport + 1);
  });

  test('long titles stay inside their cards', async ({ page }) => {
    await page.goto('/dashboard-dev');
    const viewport = page.viewportSize()!;

    // Continue-reading card with the 121-char fixture title.
    const card = page
      .locator('[data-testid="continue-reading-card"]')
      .filter({ hasText: 'Semen Retention Miracle' })
      .first();
    await expect(card).toBeVisible();
    const cardBox = await card.boundingBox();
    expect(cardBox).toBeTruthy();
    expect(cardBox!.x).toBeGreaterThanOrEqual(0);
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(viewport.width + 1);

    // Recent activity row carrying the same title.
    const activityRow = page
      .locator('[data-testid="activity-feed"] li')
      .filter({ hasText: 'Semen Retention Miracle' })
      .first();
    await expect(activityRow).toBeVisible();
    const rowBox = await activityRow.boundingBox();
    expect(rowBox).toBeTruthy();
    expect(rowBox!.x + rowBox!.width).toBeLessThanOrEqual(viewport.width + 1);
  });

  test('grids collapse on phones', async ({ page }) => {
    test.skip(
      (page.viewportSize()?.width ?? 0) >= 768,
      'phone-only assertion — desktop templates are covered by the desktop test'
    );
    await page.goto('/dashboard-dev');
    const counts = await readTrackCounts(page);
    expect(counts.stats).toBe(2);
    expect(counts.continueGrid).toBe(1);
    expect(counts.recent).toBe(2);
    expect(counts.wrapper).toBe(1);
  });
});

test.describe('Dashboard — desktop', () => {
  test('no horizontal overflow and desktop templates unchanged', async ({ page }) => {
    test.skip(
      (page.viewportSize()?.width ?? 0) < 1024,
      'desktop-only assertion — phone templates are covered by the mobile test'
    );
    await page.goto('/dashboard-dev');
    await expect(page.locator('[data-testid="dashboard-stats"]')).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(overflow).toBeLessThanOrEqual(1);

    const counts = await readTrackCounts(page);
    expect(counts.stats).toBe(4);
    expect(counts.continueGrid).toBe(3); // xl:grid-cols-3 at ≥1280px
    expect(counts.recent).toBe(4);
    expect(counts.wrapper).toBe(5);
  });
});
