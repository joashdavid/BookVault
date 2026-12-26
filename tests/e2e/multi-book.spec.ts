import { test, expect, type Page } from '@playwright/test';
import { registerViaUi, makeEpubBuffer, backendConfigured } from '../helpers';

/**
 * The reported production bug: the second uploaded book never appeared and
 * the shelf count stayed at "1 book". These scenarios pin the fix.
 */
test.describe('multi-book library @requires-backend', () => {
  test.skip(() => !backendConfigured, 'E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY not set');

  test.beforeEach(async ({ page }) => {
    await registerViaUi(page);
    await page.goto('/library');
  });

  async function uploadEpub(page: Page, title: string): Promise<void> {
    const buffer = await makeEpubBuffer(title, 'E2E Author');
    await page.getByTestId('upload-button').click();
    await expect(page.getByTestId('upload-dialog')).toBeVisible();
    await page.getByTestId('upload-input').setInputFiles({
      name: `${title.replace(/\s+/g, '-')}.epub`,
      mimeType: 'application/epub+zip',
      buffer,
    });
    await expect(page.getByTestId('upload-queue').locator('li')).toHaveCount(1, { timeout: 30_000 });
    await page.keyboard.press('Escape');
  }

  test('two consecutive uploads both appear and survive a refresh', async ({ page }) => {
    await uploadEpub(page, 'First Book Alpha');
    await expect(page.getByTestId('book-card')).toHaveCount(1, { timeout: 20_000 });

    await uploadEpub(page, 'Second Book Beta');
    await expect(page.getByTestId('book-card')).toHaveCount(2, { timeout: 20_000 });
    await expect(page.locator('[data-testid="book-card-title"]', { hasText: 'Second Book Beta' })).toBeVisible();

    // Refresh: both remain, count reflects reality.
    await page.reload();
    await expect(page.getByTestId('book-card')).toHaveCount(2, { timeout: 20_000 });
  });

  test('five consecutive uploads are all displayed', async ({ page }) => {
    const titles = ['One Alpha', 'Two Bravo', 'Three Charlie', 'Four Delta', 'Five Echo'];
    const buffer = await makeEpubBuffer('Batch Book', 'E2E Author');
    await page.getByTestId('upload-button').click();
    await page.getByTestId('upload-input').setInputFiles(
      titles.map((title) => ({
        name: `${title.replace(/\s+/g, '-')}.epub`,
        mimeType: 'application/epub+zip',
        buffer,
      }))
    );
    await expect(page.getByTestId('upload-queue').locator('li')).toHaveCount(5, { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('book-card')).toHaveCount(5, { timeout: 30_000 });
    await page.reload();
    await expect(page.getByTestId('book-card')).toHaveCount(5, { timeout: 30_000 });
  });
});
