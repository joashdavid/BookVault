import { test, expect } from '@playwright/test';
import { registerViaUi, backendConfigured, aiConfigured } from '../helpers';

/**
 * Persistent AI chat history: conversations survive reloads, can be reopened,
 * renamed and deleted. Greetings never trigger vector search but are still
 * saved. Requires the full AI stack on the test server.
 */
test.describe('AI chat history @requires-backend', () => {
  test.skip(
    () => !backendConfigured || !aiConfigured,
    'needs E2E Supabase + AI provider keys on the server'
  );

  test.beforeEach(async ({ page }) => {
    test.setTimeout(180_000);
    await registerViaUi(page);
    await page.goto('/ai-assistant');
  });

  test('conversation is saved, reopened, renamed and deleted', async ({ page }) => {
    // Small talk → direct answer (no retrieval), persisted anyway.
    await page.getByTestId('ai-input').fill('hello');
    await page.getByTestId('ai-send-button').click();
    await expect(page.getByTestId('ai-message').nth(1)).toContainText(/\S/, { timeout: 90_000 });

    // The conversation shows up in the sidebar.
    await expect(page.getByTestId('ai-conversation-item')).toHaveCount(1, { timeout: 30_000 });
    await expect(page.getByTestId('ai-conversation-item')).toContainText('hello', { ignoreCase: true });

    // Reload → history is still there; reopen it.
    await page.reload();
    await expect(page.getByTestId('ai-conversation-item')).toHaveCount(1, { timeout: 30_000 });
    await page.getByTestId('ai-conversation-item').click();
    await expect(page.getByTestId('ai-message').first()).toBeVisible({ timeout: 30_000 });

    // Rename.
    await page.getByLabel('Rename conversation').click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type('My greeting thread');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('ai-conversation-item')).toContainText('My greeting thread', {
      timeout: 15_000,
    });

    // New chat + a real (book) question → second conversation appears.
    await page.getByTestId('ai-new-chat').click();
    await page.getByTestId('ai-input').fill('What are the main lessons in this book?');
    await page.getByTestId('ai-send-button').click();
    await expect(page.getByTestId('ai-conversation-item')).toHaveCount(2, { timeout: 90_000 });

    // Delete the renamed conversation.
    await page.getByLabel('Delete conversation').first().click();
    await page.getByRole('button', { name: 'Delete' }).last().click();
    await expect(page.getByTestId('ai-conversation-item')).toHaveCount(1, { timeout: 15_000 });
  });
});
