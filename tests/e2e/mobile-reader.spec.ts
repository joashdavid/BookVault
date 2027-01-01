import { test, expect, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';

/**
 * Mobile continuous-scroll verification against the REAL reader page
 * (/reader/b-01 — "No More Mr. Nice Guy!", 219 pages, position restored to
 * page 9, profile reading_mode = continuous) served through the mock
 * Supabase backend. This is the exact scenario from the user's bug report:
 * "dashboard → open book → continuous scroll is not responsive in mobile,
 * options icons are not visible; single page is fine".
 *
 * Asserts at phone widths:
 *   • no page-level or viewer-level horizontal overflow at fit-width
 *   • the restored page renders at the correct (viewport-fitting) width
 *   • ALL toolbar controls — including the ⋮ "more options" trigger — are
 *     visible inside the viewport on the first toolbar row
 *   • zoom is reachable from the ⋮ menu and works
 */

const VIEWER = '[data-testid="pdf-viewer"]';
const AUTH_COOKIE = 'sb-localhost-auth-token';
const SESSION = {
  access_token: 'mock-access-token',
  refresh_token: 'mock-refresh-token',
  token_type: 'bearer',
  expires_in: 31536000,
  expires_at: Math.floor(Date.now() / 1000) + 31536000,
  user: { id: '00000000-0000-4000-8000-0000000000aa', email: 'qa@bookvault.test' },
};

test.beforeAll(async () => {
  await new Promise<void>((resolve) => {
    const child = spawn(process.execPath, ['tests/e2e/mock-supabase-server.mjs'], { stdio: 'ignore' });
    child.on('error', () => resolve());
    child.on('close', () => resolve());
    setTimeout(resolve, 700);
  });
});

test.beforeEach(async ({ context }) => {
  await context.addCookies([
    {
      name: AUTH_COOKIE,
      value: `base64-${Buffer.from(JSON.stringify(SESSION)).toString('base64url')}`,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
});

async function openReader(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.route('**/api/reading-progress**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { saved: true } }) })
  );
  await page.goto('/reader/b-01');
  await expect(page.locator('[data-testid="reader-container"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid="reader-container"]')).toContainText('No More Mr. Nice Guy!', { timeout: 15_000 });
  // Continuous mode is active (profile default).
  await expect(page.locator('[data-testid="reader-mode-continuous"]')).toHaveAttribute('aria-pressed', 'true', {
    timeout: 15_000,
  });
  // Restored to the saved position (page 9) and the page canvas rendered.
  await expect(page.locator('[data-testid="reader-page-input"]')).toHaveValue(/^9$/, { timeout: 30_000 });
  await expect(page.locator('[data-testid="pdf-page-slot-9"] canvas, [data-testid="pdf-page-slot-9"] img').first())
    .toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800); // settle centering + anchor
}

async function auditReader(page: Page, width: number) {
  return page.evaluate((vw) => {
    const viewer = document.querySelector('[data-testid="pdf-viewer"]') as HTMLElement | null;
    const toolbar = document.querySelector('[data-testid="pdf-toolbar"]') as HTMLElement | null;
    const more = document.querySelector('[data-testid="pdf-more-menu"]') as HTMLElement | null;
    const canvas = viewer?.querySelector('canvas, img') as HTMLElement | null;
    const box = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) };
    };
    const toolbarRect = toolbar?.getBoundingClientRect();
    const inFirstRow = more && toolbarRect ? more.getBoundingClientRect().top - toolbarRect.top < 40 : false;
    return {
      innerWidth: window.innerWidth,
      docOverflowX: document.documentElement.scrollWidth - window.innerWidth,
      viewerOverflowX: viewer ? viewer.scrollWidth - viewer.clientWidth : null,
      canvasBox: box(canvas),
      moreMenu: { present: !!more, visible: more ? more.offsetParent !== null : false, box: box(more), firstRow: inFirstRow },
      toolbarHeight: toolbarRect ? Math.round(toolbarRect.height) : null,
      vw,
    };
  }, width);
}

for (const [width, height, tag] of [
  [412, 915, 'pixel7'],
  [390, 844, 'iphone12-13'],
  [360, 800, 'small-android'],
] as const) {
  test(`continuous reader @${width}px: fits width, all icons visible`, async ({ page }) => {
    await openReader(page, width, height);
    const data = await auditReader(page, width);
    console.log(`\n===== reader continuous @${width} =====\n${JSON.stringify(data, null, 2)}`);
    await page.screenshot({ path: `test-results/reader-continuous-${tag}.png`, fullPage: false });

    expect(data.docOverflowX, 'page must not scroll horizontally').toBeLessThanOrEqual(1);
    expect(data.viewerOverflowX, 'fit-width page must fit the viewer').toBeLessThanOrEqual(1);
    expect(data.canvasBox, 'canvas rendered').not.toBeNull();
    expect(data.canvasBox!.x).toBeGreaterThanOrEqual(-1);
    expect(data.canvasBox!.right).toBeLessThanOrEqual(width + 1);
    // Every option icon reachable: the ⋮ trigger is visible and on row 1.
    expect(data.moreMenu.present, '⋮ more-options trigger rendered').toBe(true);
    expect(data.moreMenu.visible, '⋮ trigger visible').toBe(true);
    expect(data.moreMenu.box!.right).toBeLessThanOrEqual(width + 1);
    expect(data.moreMenu.firstRow, '⋮ trigger sits on the first toolbar row').toBe(true);
    expect(data.toolbarHeight, 'toolbar is a single compact row').toBeLessThan(60);
  });
}

test('continuous reader @390px: zoom reachable from the ⋮ menu', async ({ page }) => {
  await openReader(page, 390, 844);
  await page.locator('[data-testid="pdf-more-menu"]').click();
  await expect(page.locator('[data-testid="reader-zoom-in-menu"]')).toBeVisible();
  await page.locator('[data-testid="reader-zoom-in-menu"]').click();
  // 100% → 115% (custom zoom): page now wider than the viewport, pannable,
  // centered so both edges are reachable.
  await expect(page.locator('[data-testid="reader-zoom-label"]')).toHaveText(/^115%$/, { timeout: 10_000 });
  await page.waitForTimeout(500);
  const data = await auditReader(page, 390);
  console.log(`\n===== reader zoomed @390 =====\n${JSON.stringify(data, null, 2)}`);
  await page.screenshot({ path: 'test-results/reader-continuous-390-zoomed.png', fullPage: false });

  expect(data.viewerOverflowX).toBeGreaterThan(1); // zoomed out beyond fit width
  expect(data.docOverflowX).toBeLessThanOrEqual(1); // contained inside the viewer
  // Centered: roughly equal margins both sides (page pokes out left & right).
  const overflowTotal = data.viewerOverflowX!;
  const leftClip = -data.canvasBox!.x;
  const rightClip = data.canvasBox!.right - 390;
  expect(Math.abs(leftClip - rightClip)).toBeLessThanOrEqual(Math.max(12, overflowTotal * 0.1));
});

test('mode switch single → continuous keeps the toolbar responsive @390px', async ({ page }) => {
  await openReader(page, 390, 844);
  await page.locator('[data-testid="reader-mode-single"]').click();
  await expect(page.locator('[data-testid="reader-mode-single"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
  // The snapshot cache may serve an <img> instead of a freshly rendered canvas.
  await expect(page.locator(`${VIEWER} canvas, ${VIEWER} img`).first()).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(600);
  const data = await auditReader(page, 390);
  await page.screenshot({ path: 'test-results/reader-single-390.png', fullPage: false });
  expect(data.docOverflowX).toBeLessThanOrEqual(1);
  expect(data.viewerOverflowX).toBeLessThanOrEqual(1);
  expect(data.moreMenu.visible).toBe(true);
  expect(data.moreMenu.firstRow).toBe(true);

  // …and back to continuous.
  await page.locator('[data-testid="reader-mode-continuous"]').click();
  await expect(page.locator('[data-testid="reader-mode-continuous"]')).toHaveAttribute('aria-pressed', 'true', { timeout: 10_000 });
  await page.waitForTimeout(600);
  const back = await auditReader(page, 390);
  expect(back.docOverflowX).toBeLessThanOrEqual(1);
  expect(back.viewerOverflowX).toBeLessThanOrEqual(1);
  expect(back.moreMenu.visible).toBe(true);
});
