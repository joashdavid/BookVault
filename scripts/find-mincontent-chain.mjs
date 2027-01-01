import { chromium } from '@playwright/test';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 } });
await page.goto('http://127.0.0.1:3000/dashboard-dev', { waitUntil: 'networkidle' });
await page.waitForTimeout(400);
const chain = await page.evaluate(() => {
  const out = [];
  // Measure min-content of every element inside main plus the shell ancestors
  const els = [
    ...document.querySelectorAll('main'),
    ...document.querySelectorAll('main > div > *'),
    ...document.querySelectorAll('main > div > div > *'),
  ];
  for (const el of els) {
    const prev = el.style.width;
    el.style.width = 'min-content';
    const w = Math.round(el.getBoundingClientRect().width);
    el.style.width = prev;
    out.push({
      tag: el.tagName,
      tid: el.getAttribute('data-testid') || '',
      cls: (el.className || '').toString().slice(0, 60),
      minContent: w,
    });
  }
  return out.sort((a, b) => b.minContent - a.minContent).slice(0, 14);
});
console.log(JSON.stringify(chain, null, 1));
await browser.close();
