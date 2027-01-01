/**
 * Generates a deterministic stress-test PDF for the reader QA harness:
 *   public/test-fixtures/stress-220.pdf  (220 pages, mixed page sizes)
 *
 * Most pages are US-Letter portrait (612x792 → ratio 1.294, deliberately
 * different from the reader's old 1.414 fallback) and every 10th page is
 * A4 landscape (842x595 → ratio 0.707). Mixed ratios reproduce the
 * compounding offset error that made continuous scroll and page restoration
 * drift in the old reader.
 *
 * Zero dependencies — writes raw PDF objects (Helvetica base-14 font).
 * Run: node scripts/generate-test-pdf.mjs [pageCount] [outPath]
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const pageCount = Number(process.argv[2] ?? 220);
const outPath = process.argv[3] ?? 'public/test-fixtures/stress-220.pdf';

const PORTRAIT = { w: 612, h: 792 };
const LANDSCAPE = { w: 842, h: 595 };

function esc(text) {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function pageContent(page, total, size) {
  const lines = [
    `q ${size.w / size.w} 0.94 0.97 rg 0 0 ${size.w} ${size.h} re f Q`,
    `q 0.88 0.90 0.96 rg 0 0 ${size.w} 64 re f Q`,
    `BT /F1 48 Tf 0.15 0.16 0.22 rg ${(size.w - 380) / 2} ${size.h - 110} Td (Page ${page}) Tj ET`,
    `BT /F1 18 Tf 0.35 0.36 0.42 rg ${(size.w - 240) / 2} ${size.h - 150} Td (of ${total} - BookVault QA) Tj ET`,
    `BT /F1 11 Tf 0.45 0.46 0.5 rg 48 40 Td (BookVault stress fixture - page ${page}/${
      total
    } - ${size.w}x${size.h}) Tj ET`,
  ];
  // Decorative bars so every page renders visible, measurable content.
  for (let i = 0; i < 14; i += 1) {
    const y = 90 + i * ((size.h - 190) / 14);
    const w = size.w - 96 - ((i * 37) % 160);
    lines.push(`q 0.72 0.76 0.86 rg 48 ${y.toFixed(2)} ${w.toFixed(2)} 12 re f Q`);
  }
  return lines.join('\n');
}

// ── assemble PDF objects ────────────────────────────────────────────────────
// Object numbers must match push order exactly:
//   1: catalog · 2: pages tree · 3..(2+N): page objects · (3+N): font ·
//   (4+N)..(3+2N): content streams
const objects = []; // objects[n] = body of object n+1 (1-indexed)

objects.push('<< /Type /Catalog /Pages 2 0 R >>'); // 1
const kids = [];
for (let p = 1; p <= pageCount; p += 1) kids.push(`${2 + p} 0 R`);
objects.push(`<< /Type /Pages /Count ${pageCount} /Kids [${kids.join(' ')}] >>`); // 2

const fontObjIndex = 3 + pageCount; // object number the font will occupy
for (let p = 1; p <= pageCount; p += 1) {
  const size = p % 10 === 0 ? LANDSCAPE : PORTRAIT;
  const contentIndex = fontObjIndex + p;
  objects.push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${size.w} ${size.h}] ` +
      `/Resources << /Font << /F1 ${fontObjIndex} 0 R >> >> /Contents ${contentIndex} 0 R >>`
  );
}
objects.push(
  `<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`
); // font object (3 + pageCount)
for (let p = 1; p <= pageCount; p += 1) {
  const size = p % 10 === 0 ? LANDSCAPE : PORTRAIT;
  const content = pageContent(p, pageCount, size);
  objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
}

// ── serialize with xref ─────────────────────────────────────────────────────
let pdf = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
const offsets = [];
objects.forEach((body, index) => {
  offsets.push(Buffer.byteLength(pdf, 'binary'));
  pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
});

const xrefStart = Buffer.byteLength(pdf, 'binary');
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
for (const offset of offsets) {
  pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
}
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, Buffer.from(pdf, 'binary'));
console.log(
  `[bookvault] wrote ${outPath}: ${pageCount} pages, ${(
    Buffer.byteLength(pdf, 'binary') / 1024
  ).toFixed(0)} KB, ratio mix 1.294 portrait / 0.707 every 10th page`
);
