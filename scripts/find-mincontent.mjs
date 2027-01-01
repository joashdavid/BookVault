import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
await page.goto('http://127.0.0.1:3000/dashboard-dev', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const drivers = await page.evaluate(() => {
  const out = [];
  const els = document.querySelectorAll('main *');
  for (const el of els) {
    if (el.children.length > 0 && el.tagName !== 'IMG') continue; // leaves only
    const prev = el.style.width;
    el.style.width = 'min-content';
    const w = el.getBoundingClientRect().width;
    el.style.width = prev;
    if (w > 300) {
      out.push({
        tag: el.tagName,
        cls: (el.className || '').toString().slice(0, 80),
        text: (el.textContent || '').slice(0, 50),
        minContent: Math.round(w),
      });
    }
  }
  return out.sort((a, b) => b.minContent - a.minContent).slice(0, 10);
});
console.log(JSON.stringify(drivers, null, 1));
await browser.close();
