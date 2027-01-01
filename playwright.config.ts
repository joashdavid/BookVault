import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 3000);
const baseURL = process.env.E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;

/**
 * BookVault end-to-end & integration tests.
 *
 * Smoke tests (auth redirects, page rendering, health endpoint) always run.
 * Full authenticated suites run only when a throwaway test Supabase project
 * is configured via E2E_SUPABASE_URL / E2E_SUPABASE_ANON_KEY (see tests/e2e/*.spec.ts).
 */
export default defineConfig({
  testDir: './tests',
  // tests/unit/** is the vitest suite (`npm test`) — Playwright runs only .spec.ts.
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  // Dev-server on-demand compilation under parallel workers can exceed the
  // 30s default on cold caches (auth pages, reader route, mock backend).
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI
    ? [['github'], ['html', { open: 'never' }]]
    : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile-chrome', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run dev',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: {
      // The dev server boots without real credentials; suites that need a
      // real backend read E2E_SUPABASE_* and skip when absent.
      NEXT_PUBLIC_SUPABASE_URL: process.env.E2E_SUPABASE_URL ?? 'http://localhost:54321',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.E2E_SUPABASE_ANON_KEY ?? 'test-anon-key',
    },
  },
});
