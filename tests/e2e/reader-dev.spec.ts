import { test, expect, type Page } from '@playwright/test';

/**
 * PDF reader verification against the QA bench (/reader-dev) — no backend
 * needed. The bench renders the REAL ReaderShell + PdfReader with a 220-page
 * mixed-ratio stress fixture and intercepts progress APIs into localStorage.
 *
 * Checkpoints:
 *   1. Critical rendering — pages beyond #6 render, continuous scroll works
 *   2. Reading progress — exact page restoration (no "50% surprise")
 *   3. Reader controls — zoom, fit modes, fullscreen
 *   4. Mobile experience — toolbar fits, touch navigation, responsive page
 *   5. Performance — bounded canvas count while scrolling a 220-page doc
 */

const VIEWER = '[data-testid="pdf-viewer"]';
const PAGE_INPUT = '[data-testid="reader-page-input"]';

async function waitForReaderReady(page: Page) {
  await expect(page.locator('[data-testid="pdf-reader"]')).toBeVisible({ timeout: 30_000 });
  // First page canvas rendered.
  await expect(page.locator(`${VIEWER} canvas`).first()).toBeVisible({ timeout: 30_000 });
}

async function visibleCanvasCount(page: Page) {
  return page.locator(`${VIEWER} canvas`).count();
}

async function currentPage(page: Page) {
  const value = await page.locator(PAGE_INPUT).inputValue();
  return Number(value);
}

test.describe('Checkpoint 1 — critical rendering', () => {
  test('pages load far beyond #6 while continuous scrolling (220-page doc)', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);

    // Jump deep into the document via the page input (tests goToPage too).
    // Under parallel load, measurement may take a while; the fraction anchor
    // self-corrects the landing onto page 120 as batches arrive.
    await page.locator(PAGE_INPUT).fill('120');
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^120$/, { timeout: 10_000 });

    const page120 = page.locator('[data-testid="pdf-page-slot-120"]');
    // 60s: under the full parallel suite the dev server compiles on demand and
    // measurement batches interleave — slow infra must not fail the assertion.
    await expect(page120.locator('canvas, img').first()).toBeVisible({ timeout: 60_000 });
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^120$/);

    // Scroll down 15 more pages with mouse wheel — the window must follow.
    for (let i = 0; i < 22; i += 1) {
      await page.locator(VIEWER).hover();
      await page.mouse.wheel(0, 900);
      await page.waitForTimeout(90);
    }
    const current = await currentPage(page);
    // Desktop pages are ~1465px tall (≈13 pages of wheel travel), mobile
    // pages ~530px (≈37 pages for the same gesture) — accept both.
    expect(current).toBeGreaterThanOrEqual(125);
    expect(current).toBeLessThanOrEqual(170);

    // The page currently in view has actually rendered content (canvas/img).
    const slot = page.locator(`[data-testid="pdf-page-slot-${current}"]`);
    await expect(slot.locator('canvas, img').first()).toBeVisible({ timeout: 15_000 });
  });

  test('scrolling back up re-renders earlier pages reliably', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);
    await page.locator(PAGE_INPUT).fill('80');
    await page.waitForTimeout(600);
    await expect(page.locator('[data-testid="pdf-page-slot-80"] canvas, [data-testid="pdf-page-slot-80"] img').first())
      .toBeVisible({ timeout: 15_000 });

    for (let i = 0; i < 25; i += 1) {
      await page.locator(VIEWER).hover();
      await page.mouse.wheel(0, -900);
      await page.waitForTimeout(90);
    }
    const current = await currentPage(page);
    // Same gesture travels further on mobile's shorter pages.
    expect(current).toBeGreaterThanOrEqual(30);
    expect(current).toBeLessThanOrEqual(80);
    const slot = page.locator(`[data-testid="pdf-page-slot-${current}"]`);
    await expect(slot.locator('canvas, img').first()).toBeVisible({ timeout: 15_000 });
  });
});

test.describe('Checkpoint 2 — reading progress', () => {
  test('reopening restores the exact saved page (not 50%)', async ({ page }) => {
    // Simulate a saved position at page 9 (the scenario from the bug report).
    await page.goto('/reader-dev?reset=1&page=9');
    await waitForReaderReady(page);

    // The reader must open at page 9, not page 1 and not page ~110 (50%).
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^9$/, { timeout: 10_000 });

    // Move forward a couple of pages, wait for the debounced save.
    await page.locator('[aria-label="Next page"]').click();
    await page.waitForTimeout(500);
    await page.locator('[aria-label="Next page"]').click();
    await page.waitForTimeout(1400); // 800ms debounce + network (intercepted)

    // Reopen WITHOUT the ?page param → the harness serves the STORED
    // progress, exactly like the production /reader/[bookId] route.
    await page.goto('/reader-dev');
    await waitForReaderReady(page);
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^11$/, { timeout: 15_000 });

    // Stored progress must reflect page 11.
    const stored = await page.evaluate(() => window.localStorage.getItem('bookvault.reader-dev.progress'));
    expect(stored).toBeTruthy();
    const parsed = JSON.parse(stored as string);
    expect(parsed.position.page).toBe(11);
    // 11/220 ≈ 5% — decisively NOT ~50%.
    expect(parsed.progressPercent).toBeLessThan(10);
  });

  test('page number tracks the viewport while scrolling (no jumps)', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);

    await page.locator(PAGE_INPUT).fill('40');
    // Jump is instant once the target page is measured; allow for it.
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^40$/, { timeout: 5_000 });

    // Small scroll down must advance by 1-2 pages, not jump by dozens.
    await page.locator(VIEWER).hover();
    await page.mouse.wheel(0, 1200);
    await page.waitForTimeout(400);
    const afterSmall = await currentPage(page);
    expect(afterSmall).toBeGreaterThanOrEqual(40);
    expect(afterSmall).toBeLessThanOrEqual(43);
  });
});

test.describe('Checkpoint 3 — reader controls', () => {
  // The inline fit buttons are desktop-only; on mobile the same features run
  // through the ⋯ overflow menu (covered in Checkpoint 4).
  test.use({ viewport: { width: 1280, height: 800 } });

  test('zoom in/out changes rendered width and label', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);

    const canvas = page.locator(`${VIEWER} canvas`).first();
    await expect(canvas).toBeVisible({ timeout: 20_000 });
    const before = (await canvas.boundingBox())?.width ?? 0;
    expect(before).toBeGreaterThan(100);

    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.waitForTimeout(700);
    const afterIn = (await canvas.boundingBox())?.width ?? 0;
    expect(afterIn).toBeGreaterThan(before * 1.05);

    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.waitForTimeout(700);
    const afterOut = (await canvas.boundingBox())?.width ?? 0;
    expect(afterOut).toBeLessThan(before);
    await expect(page.locator('[data-testid="reader-zoom-label"]')).toContainText('%');
  });

  test('fit page shrinks so the whole page fits the viewport height', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await page.waitForTimeout(400);

    const viewport = page.viewportSize()!;
    await page.getByRole('button', { name: 'Fit page' }).click();
    await page.waitForTimeout(700);
    const canvas = page.locator(`${VIEWER} canvas`).first();
    await expect(canvas).toBeVisible();
    const box = (await canvas.boundingBox())!;
    // Whole page visible: rendered height must fit within the viewport.
    expect(box.height).toBeLessThanOrEqual(viewport.height * 0.9);
  });

  test('fit width spans the reading column', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);
    await page.getByRole('button', { name: 'Fit width' }).click();
    await page.waitForTimeout(700);
    const viewerBox = (await page.locator(VIEWER).boundingBox())!;
    const canvasBox = (await page.locator(`${VIEWER} canvas`).first().boundingBox())!;
    expect(canvasBox.width).toBeGreaterThan(viewerBox.width * 0.7);
    expect(canvasBox.width).toBeLessThanOrEqual(viewerBox.width);
  });

  test('fullscreen toggles (native API or immersive fallback)', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);
    await page.getByTestId('reader-fullscreen').click();
    await page.waitForTimeout(500);
    // Headless Chromium may not support element fullscreen; the component
    // falls back to the immersive full-viewport mode. Both count as ON.
    const state = await page.evaluate(() => ({
      native: Boolean(document.fullscreenElement),
      immersive:
        document.querySelector('[data-testid="reader-container"]')?.getAttribute('data-immersive') === 'true',
    }));
    expect(state.native || state.immersive).toBe(true);

    await page.getByTestId('reader-fullscreen').click();
    if (!state.native) {
      await expect(page.getByTestId('reader-exit-immersive')).toBeVisible();
      await page.getByTestId('reader-exit-immersive').click();
    }
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({
      native: Boolean(document.fullscreenElement),
      immersive:
        document.querySelector('[data-testid="reader-container"]')?.getAttribute('data-immersive') === 'true',
    }));
    expect(after.native || after.immersive).toBe(false);
  });
});

test.describe('Checkpoint 4 — mobile experience', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('toolbar wraps into rows without horizontal overflow', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);

    // No horizontal scrollbar on the page or the toolbar.
    const overflow = await page.evaluate(() => ({
      doc: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      toolbar: document.querySelector('[data-testid="pdf-toolbar"]')!.scrollWidth -
        document.querySelector('[data-testid="pdf-toolbar"]')!.clientWidth,
    }));
    expect(overflow.doc).toBeLessThanOrEqual(1);
    expect(overflow.toolbar).toBeLessThanOrEqual(1);

    // Touch targets at least 30px among VISIBLE buttons.
    const sizes = await page.evaluate(() => {
      const buttons = Array.from(
        document.querySelectorAll<HTMLButtonElement>('[data-testid="pdf-toolbar"] button')
      ).filter((b) => b.offsetParent !== null); // skip display:none desktop-only buttons
      return buttons.map((b) => b.getBoundingClientRect().height);
    });
    expect(sizes.length).toBeGreaterThan(0);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(30);

    // Mobile overflow menu exists and opens.
    await page.getByTestId('pdf-more-menu').click();
    await expect(page.getByRole('menu')).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Fit width' })).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('mobile page uses full width and touch navigation works', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);

    // The rendered page fills the mobile reading column.
    const canvasBox = (await page.locator(`${VIEWER} canvas`).first().boundingBox())!;
    const viewerBox = (await page.locator(VIEWER).boundingBox())!;
    expect(canvasBox.width).toBeGreaterThan(viewerBox.width * 0.7);

    // Tap next-page → page indicator advances.
    await page.getByRole('button', { name: 'Next page' }).tap();
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^2$/, { timeout: 5_000 });

    // Fullscreen on mobile: the inline button is desktop-only; real users go
    // through the header ⋯ menu. It falls back to immersive mode (no native
    // element fullscreen on mobile) — the container must switch to the
    // full-viewport state and offer an exit control.
    await page.getByTestId('reader-more-menu').tap();
    await page.getByRole('menuitem', { name: 'Full screen' }).tap();
    await page.waitForTimeout(600);
    const immersive = await page.evaluate(
      () => document.querySelector('[data-testid="reader-container"]')?.getAttribute('data-immersive') === 'true'
    );
    const native = await page.evaluate(() => Boolean(document.fullscreenElement));
    expect(immersive || native).toBe(true);
    if (immersive) {
      await expect(page.getByTestId('reader-exit-immersive')).toBeVisible();
      await page.getByTestId('reader-exit-immersive').tap();
      await page.waitForTimeout(300);
      expect(
        await page.evaluate(
          () => document.querySelector('[data-testid="reader-container"]')?.getAttribute('data-immersive')
        )
      ).toBeNull();
    }
  });

  test('switching single ↔ continuous preserves the reading position', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);

    // Go deep in continuous mode.
    await page.locator(PAGE_INPUT).fill('60');
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^60$/, { timeout: 10_000 });

    // Continuous → single: the same page must be shown.
    await page.getByTestId('reader-mode-single').click();
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^60$/, { timeout: 10_000 });
    await expect(page.locator('[data-testid="pdf-single-page-swipe"] canvas, [data-testid="pdf-single-page-swipe"] img').first())
      .toBeVisible({ timeout: 20_000 });

    // Advance one page in single mode, then back to continuous.
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^61$/, { timeout: 10_000 });

    await page.getByTestId('reader-mode-continuous').click();
    // Continuous restores page 61's exact top (allow the transition to settle).
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^61$/, { timeout: 10_000 });
    await page.waitForTimeout(800);
    // Viewport-independent check: page 61 must sit at the top of the
    // reading viewport (works for both desktop and mobile page sizes).
    const aligned = await page.evaluate(() => {
      const viewer = document.querySelector('[data-testid="pdf-viewer"]');
      const slot = document.querySelector('[data-testid="pdf-page-slot-61"]');
      if (!viewer || !slot) return null;
      const gap = viewer.getBoundingClientRect().top;
      const top = slot.getBoundingClientRect().top - gap;
      return { top, height: slot.getBoundingClientRect().height };
    });
    expect(aligned).not.toBeNull();
    expect(aligned!.top).toBeGreaterThan(-aligned!.height * 0.6);
    expect(aligned!.top).toBeLessThan(aligned!.height * 0.6);
  });

  test('mobile progress restoration works after reload', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=7');
    await waitForReaderReady(page);
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^7$/, { timeout: 10_000 });
    // Reopen without the ?page param → restore from stored progress.
    await page.goto('/reader-dev');
    await waitForReaderReady(page);
    await expect(page.locator(PAGE_INPUT)).toHaveValue(/^7$/, { timeout: 15_000 });
  });
});

test.describe('Checkpoint 5 — performance', () => {
  test('canvas count stays bounded while traversing the whole document', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);

    let maxCanvases = 0;
    for (let i = 0; i < 60; i += 1) {
      await page.locator(VIEWER).hover();
      await page.mouse.wheel(0, 2600);
      await page.waitForTimeout(140);
      const count = await visibleCanvasCount(page);
      maxCanvases = Math.max(maxCanvases, count);
      const current = await currentPage(page);
      if (current >= 180) break;
    }
    expect(maxCanvases).toBeGreaterThan(0);
    expect(maxCanvases).toBeLessThanOrEqual(18); // virtualization keeps memory bounded

    const current = await currentPage(page);
    expect(current).toBeGreaterThan(100);
  });

  test('reader page becomes interactive quickly', async ({ page }) => {
    const start = Date.now();
    await page.goto('/reader-dev?reset=1&page=1');
    await waitForReaderReady(page);
    const elapsed = Date.now() - start;
    // Comfortable budget for dev-mode rendering of the first page.
    expect(elapsed).toBeLessThan(20_000);
  });
});

test.describe('Checkpoint 4b — continuous zoom & pan (mobile responsiveness)', () => {
  /** Zoom controls are inline on ≥sm screens and in the ⋮ overflow menu on
   *  phones (the inline group cannot fit one row there). */
  const zoomBy = async (page: Page, delta: 1 | -1) => {
    const inline = page.locator(delta === 1 ? '[aria-label="Zoom in"]' : '[aria-label="Zoom out"]');
    if (await inline.isVisible().catch(() => false)) {
      await inline.click();
    } else {
      await page.locator('[data-testid="pdf-more-menu"]').click();
      await page
        .locator(delta === 1 ? '[data-testid="reader-zoom-in-menu"]' : '[data-testid="reader-zoom-out-menu"]')
        .click();
    }
  };

  test('zoomed pages are centered, pannable, and never cut off', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1&mode=continuous');
    await waitForReaderReady(page);

    const viewerState = () =>
      page.evaluate(() => {
        const el = document.querySelector('[data-testid="pdf-viewer"]') as HTMLElement | null;
        if (!el) return null;
        return {
          sw: el.scrollWidth,
          cw: el.clientWidth,
          sl: el.scrollLeft,
          st: el.scrollTop,
          ta: getComputedStyle(el).touchAction,
        };
      });

    // Fit width: no horizontal overflow, vertical-only touch.
    const fit = await viewerState();
    expect(fit).not.toBeNull();
    expect(fit!.sw).toBeLessThanOrEqual(fit!.cw + 2);
    expect(fit!.ta).not.toContain('pan-x');

    // Zoom in twice → content wider than the viewport.
    await zoomBy(page, 1);
    await zoomBy(page, 1);
    await page.waitForTimeout(700);
    const zoomed = await viewerState();
    expect(zoomed).not.toBeNull();
    expect(zoomed!.sw).toBeGreaterThan(zoomed!.cw + 50);
    // The visible slice is centered — the page is NOT left-cut.
    expect(Math.abs(zoomed!.sl - (zoomed!.sw - zoomed!.cw) / 2)).toBeLessThanOrEqual(2);
    // Touch devices can pan horizontally now.
    expect(zoomed!.ta).toContain('pan-x');

    // A user pan is preserved while scrolling vertically (no re-center fight).
    await page.evaluate(() => {
      const el = document.querySelector('[data-testid="pdf-viewer"]') as HTMLElement;
      el.scrollLeft = 0;
    });
    await page.locator(VIEWER).hover();
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(350);
    const panned = await viewerState();
    expect(panned).not.toBeNull();
    expect(panned!.sl).toBeLessThanOrEqual(2);
    expect(panned!.st).toBeGreaterThan(100);

    // Zoom back out → overflow collapses and the offset resets.
    await zoomBy(page, -1);
    await zoomBy(page, -1);
    await page.waitForTimeout(700);
    const back = await viewerState();
    expect(back).not.toBeNull();
    expect(back!.sw).toBeLessThanOrEqual(back!.cw + 2);
    expect(back!.sl).toBeLessThanOrEqual(2);
    expect(back!.ta).not.toContain('pan-x');
  });

  test('pinch gesture settles without a canvas re-render storm', async ({ page }) => {
    await page.goto('/reader-dev?reset=1&page=1&mode=continuous');
    await waitForReaderReady(page);
    await page.waitForTimeout(800);

    // Count canvas remounts while a pinch gesture runs.
    await page.evaluate(() => {
      const viewer = document.querySelector('[data-testid="pdf-viewer"]');
      if (!viewer) return;
      let added = 0;
      const obs = new MutationObserver((muts) => {
        for (const m of muts) {
          m.addedNodes.forEach((n) => {
            if (n instanceof HTMLCanvasElement) added += 1;
          });
        }
      });
      obs.observe(viewer, { childList: true, subtree: true });
      (window as unknown as { __pinchAdded: () => number }).__pinchAdded = () => {
        obs.disconnect();
        return added;
      };
    });

    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: 150, y: 400, id: 1 },
        { x: 250, y: 400, id: 2 },
      ],
    });
    for (let step = 1; step <= 8; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          { x: 150 - step * 10, y: 400, id: 1 },
          { x: 250 + step * 10, y: 400, id: 2 },
        ],
      });
      await page.waitForTimeout(55);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(900);

    const added = await page.evaluate(
      () => (window as unknown as { __pinchAdded?: () => number }).__pinchAdded?.() ?? -1
    );
    const label = (await page.locator('[data-testid="reader-zoom-label"]').textContent())?.trim();
    // The gesture must zoom (label ≠ 100%) and stay bounded — the debounced
    // commit re-renders at most a handful of times, not once per touchmove.
    expect(label).not.toBe('100%');
    expect(added).toBeGreaterThanOrEqual(1);
    expect(added).toBeLessThanOrEqual(6);

    // After the gesture the zoomed page is centered, not left-cut.
    const state = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="pdf-viewer"]') as HTMLElement;
      return { sw: el.scrollWidth, cw: el.clientWidth, sl: el.scrollLeft };
    });
    if (state.sw > state.cw) {
      expect(Math.abs(state.sl - (state.sw - state.cw) / 2)).toBeLessThanOrEqual(2);
    }
  });
});
