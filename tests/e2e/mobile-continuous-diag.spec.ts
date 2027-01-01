import { test, expect, type Page } from '@playwright/test';

/**
 * DIAGNOSTIC spec — mobile continuous-scroll responsiveness.
 * Reproduces the user report: "continuous scroll not responsive in mobile,
 * options icons not visible; single page is fine".
 *
 * Measures (per mode):
 *   • page-level horizontal overflow   (document.scrollWidth vs innerWidth)
 *   • viewer-level horizontal overflow (viewer.scrollWidth vs clientWidth)
 *   • rendered page box vs viewport    (canvas boundingBox)
 *   • toolbar overflow + "more options" button visibility
 * and saves screenshots for visual inspection.
 */

const VIEWER = '[data-testid="pdf-viewer"]';
const TOOLBAR = '[data-testid="pdf-toolbar"]';

async function measure(page: Page, label: string) {
  const data = await page.evaluate(
    ({ viewerSel, toolbarSel }) => {
      const doc = document.documentElement;
      const viewer = document.querySelector(viewerSel) as HTMLElement | null;
      const toolbar = document.querySelector(toolbarSel) as HTMLElement | null;
      const canvas = viewer?.querySelector('canvas') as HTMLCanvasElement | null;
      const more = document.querySelector('[data-testid="pdf-more-menu"]') as HTMLElement | null;

      const box = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height, right: r.right, bottom: r.bottom };
      };

      const toolbarButtons = toolbar
        ? Array.from(toolbar.querySelectorAll('button')).map((b) => {
            const r = b.getBoundingClientRect();
            return {
              label: b.getAttribute('aria-label') ?? b.textContent?.trim().slice(0, 18) ?? '?',
              visible: r.width > 0 && r.height > 0,
              right: Math.round(r.right),
              offscreen: r.right > window.innerWidth + 1,
            };
          })
        : [];

      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        docScrollWidth: doc.scrollWidth,
        pageOverflowX: doc.scrollWidth - window.innerWidth,
        viewer: {
          clientWidth: viewer?.clientWidth ?? null,
          scrollWidth: viewer?.scrollWidth ?? null,
          overflow: viewer ? viewer.scrollWidth - viewer.clientWidth : null,
          scrollTop: viewer?.scrollTop ?? null,
        },
        canvasBox: box(canvas),
        moreMenu: {
          present: !!more,
          visible: more ? more.offsetParent !== null : false,
          box: box(more),
        },
        toolbar: {
          clientWidth: toolbar?.clientWidth ?? null,
          scrollWidth: toolbar?.scrollWidth ?? null,
          overflow: toolbar ? toolbar.scrollWidth - toolbar.clientWidth : null,
          buttons: toolbarButtons,
        },
      };
    },
    { viewerSel: VIEWER, toolbarSel: TOOLBAR }
  );

  console.log(`\n===== ${label} =====`);
  console.log(JSON.stringify(data, null, 2));
  return data;
}

for (const mode of ['continuous', 'single'] as const) {
  test.describe(`mobile diag — ${mode}`, () => {
    test(`fit-width default: overflow + toolbar audit`, async ({ page }) => {
      await page.setViewportSize({ width: 412, height: 915 });
      await page.goto(`/reader-dev?reset=1&page=9&mode=${mode}&fit=width`);
      await expect(page.locator('[data-testid="pdf-reader"]')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator(`${VIEWER} canvas`).first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1200); // settle restore + centering

      const data = await measure(page, `${mode} / fit=width`);
      await page.screenshot({ path: `test-results/diag-${mode}-fitwidth.png`, fullPage: false });

      // Report — assertions only warn so the diagnostics always complete.
      const issues: string[] = [];
      if (data.pageOverflowX > 1) issues.push(`PAGE-level horizontal overflow: ${data.pageOverflowX}px`);
      if ((data.viewer.overflow ?? 0) > 1)
        issues.push(`VIEWER horizontal overflow: ${data.viewer.overflow}px (page wider than viewport at fit-width!)`);
      if (!data.moreMenu.present || !data.moreMenu.visible)
        issues.push('mobile "more options" (⋮) button missing/not visible');
      const offscreen = data.toolbar.buttons.filter((b) => b.offscreen);
      if (offscreen.length > 0)
        issues.push(`toolbar buttons off-screen: ${offscreen.map((b) => b.label).join(', ')}`);
      console.log(issues.length ? `ISSUES: ${issues.join(' | ')}` : 'NO ISSUES');
    });

    test(`restored "actual" fit (saved from desktop): overflow audit`, async ({ page }) => {
      await page.setViewportSize({ width: 412, height: 915 });
      await page.goto(`/reader-dev?reset=1&page=9&mode=${mode}&fit=actual`);
      await expect(page.locator('[data-testid="pdf-reader"]')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator(`${VIEWER} canvas`).first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1200);

      const data = await measure(page, `${mode} / fit=actual`);
      await page.screenshot({ path: `test-results/diag-${mode}-actual.png`, fullPage: false });

      const canvas = data.canvasBox;
      if (canvas) {
        const clippedRight = canvas.right > data.innerWidth + 1;
        console.log(
          `canvas right=${Math.round(canvas.right)} vs innerWidth=${data.innerWidth} → ${
            clippedRight ? 'CLIPPED right (needs centering/pan)' : 'ok'
          }; canvas left=${Math.round(canvas.x)} (should be ≥ 0)`
        );
        if (canvas.x < -1) console.log('ISSUE: canvas starts off-screen LEFT (never centered)');
      }
    });

    test(`custom zoom 150%: overflow + pan audit`, async ({ page }) => {
      await page.setViewportSize({ width: 412, height: 915 });
      await page.goto(`/reader-dev?reset=1&page=9&mode=${mode}&fit=width&scale=1.5`);
      await expect(page.locator('[data-testid="pdf-reader"]')).toBeVisible({ timeout: 30_000 });
      await expect(page.locator(`${VIEWER} canvas`).first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(1200);

      const data = await measure(page, `${mode} / zoom 150%`);
      await page.screenshot({ path: `test-results/diag-${mode}-zoom150.png`, fullPage: false });
      const canvas = data.canvasBox;
      if (canvas) {
        console.log(
          `canvas left=${Math.round(canvas.x)} right=${Math.round(canvas.right)} innerWidth=${data.innerWidth}`
        );
        if (canvas.x < -1 && (data.viewer.overflow ?? 0) > 1)
          console.log('ISSUE: zoomed page never centered — right side unreachable by default');
      }
    });
  });
}
