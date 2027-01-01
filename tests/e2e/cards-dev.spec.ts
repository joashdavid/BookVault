import { test, expect } from '@playwright/test';

/**
 * Card layout regression — /cards-dev QA bench (no backend needed).
 *
 * The bench replays the legacy /currently-reading card markup next to the
 * production CurrentlyReadingCard with fixture data (long titles).
 *
 * Root cause regression-guarded here: a `grid` without an explicit mobile
 * column template sizes its implicit track to the card's min-content; the
 * nowrap title inflated that min-content and pushed the page ~600px past the
 * phone viewport (page rendered like a zoomed-out desktop site).
 *
 * Checkpoints:
 *   1. Production card — no horizontal overflow at phone width
 *   2. Production card — title stays inside the card bounds
 *   3. Legacy markup — still reproduces overflow (proves the bench detects it)
 *   4. Desktop — unaffected
 */

async function pageOverflow(page: import('@playwright/test').Page) {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth
  );
}

/** The bench applies ?only= after mount — wait for the swap to settle. */
async function waitForBenchFilter(page: import('@playwright/test').Page, only: 'fixed' | 'current') {
  const hiddenSection = only === 'fixed' ? 'harness-current' : 'harness-fixed';
  await expect(page.locator(`[data-testid="${hiddenSection}"]`)).toHaveCount(0, { timeout: 10_000 });
}

test.describe('Currently Reading card — mobile (Pixel 7)', () => {
  test('production card causes no horizontal page overflow', async ({ page }) => {
    await page.goto('/cards-dev?only=fixed');
    await waitForBenchFilter(page, 'fixed');
    await expect(page.locator('[data-testid="currently-reading-card"]').first()).toBeVisible();
    const overflow = await pageOverflow(page);
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test('long title stays inside its card', async ({ page }) => {
    await page.goto('/cards-dev?only=fixed');
    await waitForBenchFilter(page, 'fixed');
    const card = page
      .locator('[data-testid="harness-fixed-card-fix-0001"] [data-testid="currently-reading-card"]')
      .first();
    await expect(card).toBeVisible();
    const cardBox = await card.boundingBox();
    const title = card.locator('p').first();
    const titleBox = await title.boundingBox();
    expect(cardBox).toBeTruthy();
    expect(titleBox).toBeTruthy();
    const viewport = page.viewportSize()!;
    expect(cardBox!.x).toBeGreaterThanOrEqual(0);
    expect(cardBox!.x + cardBox!.width).toBeLessThanOrEqual(viewport.width + 1);
    expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(cardBox!.x + cardBox!.width + 1);
  });

  test('bench integrity: legacy markup still reproduces the overflow', async ({ page }) => {
    test.skip(
      (page.viewportSize()?.width ?? 0) >= 1024,
      'the legacy overflow only manifests at phone width'
    );
    await page.goto('/cards-dev?only=current');
    await waitForBenchFilter(page, 'current');
    await expect(page.locator('[data-testid^="harness-card-"]').first()).toBeVisible();
    const overflow = await pageOverflow(page);
    expect(overflow).toBeGreaterThan(100);
  });
});

test.describe('Currently Reading card — desktop', () => {
  test('production card causes no horizontal page overflow', async ({ page }) => {
    await page.goto('/cards-dev?only=fixed');
    await waitForBenchFilter(page, 'fixed');
    await expect(page.locator('[data-testid="currently-reading-card"]').first()).toBeVisible();
    const overflow = await pageOverflow(page);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
