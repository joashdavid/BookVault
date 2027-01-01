import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
await page.goto('http://127.0.0.1:3000/dashboard-dev', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const culprits = await page.evaluate(() => {
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (r.width > 500 && el.children.length === 0) {
      out.push({
        tag: el.tagName,
        cls: (el.className || '').toString().slice(0, 90),
        text: (el.textContent || '').slice(0, 60),
        width: Math.round(r.width),
      });
    }
  }
  return out.sort((a, b) => b.width - a.width).slice(0, 12);
});
console.log(JSON.stringify(culprits, null, 1));
// Also report widest leaf + intermediate flex items
const chain = await page.evaluate(() => {
  let el = document.querySelector('[data-testid="dashboard-bench"]');
  const path = [];
  while (el && el !== document.body) {
    const r = el.getBoundingClientRect();
    path.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 70), w: Math.round(r.width) });
    el = el.parentElement;
  }
  return path;
});
console.log(JSON.stringify(chain, null, 1));
await browser.close();
