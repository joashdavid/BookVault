import { test, expect } from '@playwright/test';
import { registerViaUi, backendConfigured } from '../helpers';

// ── Always-run smoke tests (no Supabase backend needed) ─────────────────────

test.describe('auth smoke', () => {
  test('dashboard redirects unauthenticated visitors to login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('library redirects unauthenticated visitors to login', async ({ page }) => {
    await page.goto('/library');
    await expect(page).toHaveURL(/\/login/);
  });

  test('login page renders the form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByTestId('login-email')).toBeVisible();
    await expect(page.getByTestId('login-password')).toBeVisible();
    await expect(page.getByTestId('login-submit')).toBeVisible();
  });

  test('register page renders the form', async ({ page }) => {
    await page.goto('/register');
    await expect(page.getByTestId('register-email')).toBeVisible();
    await expect(page.getByTestId('register-password')).toBeVisible();
    await expect(page.getByTestId('register-submit')).toBeVisible();
  });

  test('health endpoint responds with service info', async ({ request }) => {
    const response = await request.get('/api/health');
    expect(response.ok()).toBeTruthy();
    const payload = await response.json();
    expect(payload.data.service).toBe('bookvault');
    expect(typeof payload.data.supabaseConfigured).toBe('boolean');
  });
});

// ── Full registration/login round-trip (needs a real test Supabase) ─────────

test.describe('auth flows @requires-backend', () => {
  test.skip(() => !backendConfigured, 'E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY not set');

  test('register → dashboard → sign out → sign in again', async ({ page }) => {
    const email = await registerViaUi(page);
    await expect(page.getByTestId('nav-dashboard')).toBeVisible();

    // Sign out
    await page.getByTestId('user-menu').click();
    await page.getByTestId('sign-out').click();
    await page.waitForURL(/\/login/);

    // Sign back in
    await page.getByTestId('login-email').fill(email);
    await page.getByTestId('login-password').fill('sup3rsecret-pass');
    await page.getByTestId('login-submit').click();
    await page.waitForURL(/\/dashboard/);
    await expect(page.getByTestId('nav-dashboard')).toBeVisible();
  });

  test('wrong password shows an error and does not sign in', async ({ page }) => {
    await page.goto('/login');
    await page.getByTestId('login-email').fill('nobody-e2e@bookvault.test');
    await page.getByTestId('login-password').fill('wrong-password');
    await page.getByTestId('login-submit').click();
    await expect(page.locator('[role="alert"]')).toBeVisible();
    await expect(page).not.toHaveURL(/\/dashboard/);
  });
});
