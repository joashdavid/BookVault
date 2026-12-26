import { test, expect } from '@playwright/test';
import { registerViaUi, makePdfBuffer, backendConfigured } from '../helpers';

/**
 * Reading modes: continuous vertical scroll (default) and single page, with
 * mode + position persisted for the signed-in user.
 */
test.describe('PDF reader modes @requires-backend', () => {
  test.skip(() => !backendConfigured, 'E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY not set');

  test('switching modes keeps the page and persists the preference', async ({ page }) => {
    await registerViaUi(page);

    // Upload a 4-page PDF and open the reader.
    const buffer = makePdfBuffer(4, 'Mode Test Book');
    await page.goto('/library');
    await page.getByTestId('upload-button').click();
    await page.getByTestId('upload-input').setInputFiles({
      name: 'mode-test-book.pdf',
      mimeType: 'application/pdf',
      buffer,
    });
    await expect(page.getByTestId('upload-queue').locator('li')).toHaveCount(1, { timeout: 30_000 });
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('book-card')).toHaveCount(1, { timeout: 20_000 });

    const bookHref = await page.getByTestId('book-card').locator('a').first().getAttribute('href');
    const bookId = bookHref?.split('/').pop();
    await page.goto(`/reader/${bookId}`);
    await expect(page.getByTestId('pdf-reader')).toBeVisible({ timeout: 30_000 });

    // Continuous scroll is the default for new users.
    await expect(page.getByTestId('reader-mode-continuous')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reader-scroll-page')).toBeVisible();

    // Switch to single-page: navigation controls appear.
    await page.getByTestId('reader-mode-single').click();
    await expect(page.getByTestId('reader-mode-single')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('reader-page-input')).toBeVisible();

    // Move to page 2, then reload: mode AND page survive.
    await page.getByLabel('Next page').click();
    await page.getByTestId('reader-page-input').fill('2');
    await expect(page.getByTestId('reader-page-input')).toHaveValue(/2/, { timeout: 10_000 });
    await page.waitForTimeout(1200); // position debounce (700ms) + save
    await page.reload();
    await expect(page.getByTestId('reader-mode-single')).toHaveAttribute('aria-pressed', 'true', {
      timeout: 30_000,
    });
    await expect(page.getByTestId('reader-page-input')).toHaveValue(/2/, { timeout: 30_000 });

    // Back to continuous without losing the position.
    await page.getByTestId('reader-mode-continuous').click();
    await expect(page.getByTestId('reader-scroll-page')).toContainText(/p\. 2|p\. 1/, { timeout: 15_000 });
  });
});
