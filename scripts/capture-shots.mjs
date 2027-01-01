// Capture verification screenshots of the reader (desktop + mobile).
import { chromium, devices } from '@playwright/test';

const BASE = 'http://127.0.0.1:3000';
const OUT = '/home/z/my-project/BookVault/test-results/shots';
import { mkdirSync } from 'node:fs';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();

// Desktop
const desktop = await browser.newContext({ viewport: { width: 1366, height: 850 } });
const d = await desktop.newPage();
await d.goto(`${BASE}/reader-dev?reset=1&page=1`);
await d.waitForSelector('[data-testid="pdf-viewer"] canvas', { timeout: 30000 });
await d.waitForTimeout(1500);
await d.screenshot({ path: `${OUT}/desktop-continuous.png` });

// single-page mode
await d.getByTestId('reader-mode-single').click();
await d.waitForTimeout(1200);
await d.screenshot({ path: `${OUT}/desktop-single.png` });

// back to continuous + scrolled deep
await d.getByTestId('reader-mode-continuous').click();
await d.locator('[data-testid="reader-page-input"]').fill('150');
await d.waitForTimeout(1500);
await d.screenshot({ path: `${OUT}/desktop-page150.png` });
await desktop.close();

// Mobile
const mobile = await browser.newContext({ ...devices['Pixel 7'], hasTouch: true });
const m = await mobile.newPage();
await m.goto(`${BASE}/reader-dev?reset=1&page=1`);
await m.waitForSelector('[data-testid="pdf-viewer"] canvas', { timeout: 30000 });
await m.waitForTimeout(1500);
await m.screenshot({ path: `${OUT}/mobile-continuous.png` });

// pdf toolbar overflow menu open
await m.getByTestId('pdf-more-menu').tap();
await m.waitForTimeout(600);
await m.screenshot({ path: `${OUT}/mobile-toolbar-menu.png` });
await m.keyboard.press('Escape');

// header overflow menu open
await m.getByTestId('reader-more-menu').tap();
await m.waitForTimeout(600);
await m.screenshot({ path: `${OUT}/mobile-header-menu.png` });
await m.keyboard.press('Escape');
await m.waitForTimeout(300);

// immersive fullscreen
await m.getByTestId('reader-more-menu').tap();
await m.getByRole('menuitem', { name: 'Full screen' }).tap();
await m.waitForTimeout(800);
await m.screenshot({ path: `${OUT}/mobile-immersive.png` });

await browser.close();
console.log('screenshots written to', OUT);
