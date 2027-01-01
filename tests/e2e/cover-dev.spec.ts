import { test, expect } from '@playwright/test';

/**
 * Cover generation — /cover-dev QA bench (no backend needed).
 *
 * Verifies the production PDF-first-page cover pipeline end to end in a real
 * browser: fixture download → pdfjs worker render → canvas → JPEG blob.
 */
test.describe('PDF cover generation', () => {
  test('renders page 1 of the stress fixture as a JPEG cover', async ({ page }) => {
    await page.goto('/cover-dev');

    await page.locator('[data-testid="cover-generate"]').click();
    await expect(page.locator('[data-testid="cover-result"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-testid="cover-error"]')).toHaveCount(0);

    const stats = await page.locator('[data-testid="cover-stats"]').innerText();
    const bytes = Number(stats.match(/([\d,]+) bytes/)?.[1]?.replace(/,/g, '') ?? 0);
    expect(bytes).toBeGreaterThan(5_000); // a real rendered page, not a blank stub

    const image = page.locator('[data-testid="cover-image"]');
    await expect(image).toBeVisible();
    // Natural size ≈ 600px wide (TARGET_WIDTH), portrait-ish for A4.
    const size = await image.evaluate((el: HTMLImageElement) => ({
      w: el.naturalWidth,
      h: el.naturalHeight,
    }));
    expect(size.w).toBe(600);
    expect(size.h).toBeGreaterThan(600);
  });

  test('generated cover has painted pixels (not a blank white page)', async ({ page }) => {
    await page.goto('/cover-dev');
    await page.locator('[data-testid="cover-generate"]').click();
    await expect(page.locator('[data-testid="cover-image"]')).toBeVisible({ timeout: 30_000 });

    // Draw the generated JPEG into a canvas and check pixel variance.
    const nonWhiteRatio = await page.evaluate(async () => {
      const img = document.querySelector('[data-testid="cover-image"]') as HTMLImageElement;
      await img.decode();
      const canvas = document.createElement('canvas');
      const scale = 64 / img.naturalWidth;
      canvas.width = 64;
      canvas.height = Math.round(img.naturalHeight * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let nonWhite = 0;
      let total = 0;
      for (let i = 0; i < data.length; i += 4) {
        total += 1;
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        if (r < 245 || g < 245 || b < 245) nonWhite += 1;
      }
      return nonWhite / total;
    });
    // The stress fixture's first page has a coloured title block — expect a
    // meaningful share of painted pixels.
    expect(nonWhiteRatio).toBeGreaterThan(0.05);
  });
});
