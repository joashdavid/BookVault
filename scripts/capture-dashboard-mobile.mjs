// Capture mobile-layout verification screenshots of the dashboard QA bench
// (/dashboard-dev) and report horizontal-overflow metrics per viewport.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = 'http://127.0.0.1:3000';
const OUT = '/home/z/my-project/BookVault/test-results/shots';
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: 'phone-360', width: 360, height: 800, dsf: 3 },
  { name: 'phone-390', width: 390, height: 844, dsf: 3 },
  { name: 'pixel7-412', width: 412, height: 915, dsf: 2.625 },
  { name: 'desktop-1366', width: 1366, height: 900, dsf: 1 },
];

const browser = await chromium.launch();

for (const vp of VIEWPORTS) {
  const isMobile = vp.width < 800;
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.dsf,
    isMobile,
    hasTouch: isMobile,
  });
  const page = await context.newPage();
  await page.goto(`${BASE}/dashboard-dev`, { waitUntil: 'networkidle' });
  await page.waitForSelector('[data-testid="dashboard-stats"]', { timeout: 30000 });
  await page.waitForTimeout(300);

  const metrics = await page.evaluate(() => {
    const el = document.documentElement;
    const sections = {};
    for (const [id, node] of Object.entries({
      stats: document.querySelector('[data-testid="dashboard-stats"]'),
      continueGrid: document.querySelector('[data-testid="continue-grid"]'),
      recentGrid: document.querySelector('[data-testid="recent-grid"]'),
      activity: document.querySelector('[data-testid="activity-feed"]'),
      collections: document.querySelector('[data-testid="collections-grid"]'),
    })) {
      if (node) {
        const r = node.getBoundingClientRect();
        sections[id] = { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) };
      }
    }
    return {
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      overflow: el.scrollWidth - el.clientWidth,
      bodyScrollWidth: document.body.scrollWidth,
      sections,
    };
  });

  console.log(`[${vp.name}] viewport=${vp.width} scrollWidth=${metrics.scrollWidth} clientWidth=${metrics.clientWidth} overflow=${metrics.overflow}px`);
  console.log(`    sections: ${JSON.stringify(metrics.sections)}`);

  await page.screenshot({ path: `${OUT}/dashboard-${vp.name}.png`, fullPage: true });
  await context.close();
}

await browser.close();
console.log('screenshots written to', OUT);
