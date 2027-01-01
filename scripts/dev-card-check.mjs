/**
 * Ad-hoc diagnostic: measure the /cards-dev bench at mobile width.
 * Reports horizontal overflow, per-card title bounds vs card bounds,
 * and the computed styles of the truncation chain.
 *
 * Usage: node scripts/dev-card-check.mjs [url] [width] [height]
 */
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:3000/cards-dev';
const width = Number(process.argv[3] ?? 412);
const height = Number(process.argv[4] ?? 915);

const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width, height },
  deviceScaleFactor: 2.625,
  isMobile: true,
  hasTouch: true,
});
const page = await context.newPage();
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(800);

const report = await page.evaluate(() => {
  const doc = document.documentElement;
  const cards = [...document.querySelectorAll('[data-testid^="harness-card-"], [data-testid^="harness-fixed-card-"]')];
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    scrollWidth: doc.scrollWidth,
    clientWidth: doc.clientWidth,
    horizontalOverflow: doc.scrollWidth > doc.clientWidth,
    cards: cards.map((wrap) => {
      const card = wrap.querySelector('a');
      const title = wrap.querySelector('p');
      const cs = title ? getComputedStyle(title) : null;
      const chain = [];
      let el = title;
      while (el && el !== document.body) {
        const s = getComputedStyle(el);
        chain.push({
          tag: el.tagName,
          cls: (el.className ?? '').toString().slice(0, 80),
          display: s.display,
          minWidth: s.minWidth,
          overflow: s.overflowX,
          width: Math.round(el.getBoundingClientRect().width),
          right: Math.round(el.getBoundingClientRect().right),
        });
        el = el.parentElement;
      }
      return {
        id: wrap.dataset.testid,
        cardWidth: card ? Math.round(card.getBoundingClientRect().width) : null,
        cardRight: card ? Math.round(card.getBoundingClientRect().right) : null,
        titleWidth: title ? Math.round(title.getBoundingClientRect().width) : null,
        titleRight: title ? Math.round(title.getBoundingClientRect().right) : null,
        titleScrollWidth: title ? title.scrollWidth : null,
        overflow: cs ? `${cs.overflowX}/${cs.whiteSpace}/${cs.textOverflow}` : null,
        chain,
      };
    }),
  };
});

console.log(JSON.stringify(report, null, 2));

await page.screenshot({ path: '/tmp/render/cards-dev-mobile.png', fullPage: true });
console.log('screenshot: /tmp/render/cards-dev-mobile.png');

await browser.close();
