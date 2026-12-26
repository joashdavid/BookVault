import JSZip from 'jszip';
import type { Page } from '@playwright/test';

/**
 * Builds a small but fully valid EPUB 3 file for upload tests.
 * The server content-sniffs (ZIP + mimetype entry) and extracts the OPF
 * metadata, so the file must be structurally correct.
 */
export async function makeEpubBuffer(
  title = 'E2E Test Book',
  author = 'Playwright Bot'
): Promise<Buffer> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });

  zip.file(
    'META-INF/container.xml',
    `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`
  );

  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:8f0e3c8a-2f05-4f3e-9f7f-e2etestbook</dc:identifier>
    <dc:title>${title}</dc:title>
    <dc:creator>${author}</dc:creator>
    <dc:language>en</dc:language>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ch1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="ch1"/>
  </spine>
</package>`
  );

  const paragraphs = Array.from(
    { length: 12 },
    (_, index) =>
      `<p>Paragraph ${index + 1}: The discipline of attention is the beginning of every serious reading practice. What you notice shapes what you remember, and what you remember shapes what you can use.</p>`
  ).join('\n');

  zip.file(
    'OEBPS/chapter1.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Chapter One</title></head>
<body>
  <h1>Chapter One — On Attention</h1>
  ${paragraphs}
</body>
</html>`
  );

  zip.file(
    'OEBPS/nav.xhtml',
    `<?xml version="1.0" encoding="UTF-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops">
<body><nav epub:type="toc"><ol><li><a href="chapter1.xhtml">Chapter One</a></li></ol></nav></body>
</html>`
  );

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) as Promise<Buffer>;
}

/** Registers a fresh unique user through the UI and lands on /dashboard. */
export async function registerViaUi(page: Page): Promise<string> {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@bookvault.test`;
  await page.goto('/register');
  await page.getByTestId('register-name').fill('E2E Reader');
  await page.getByTestId('register-email').fill(email);
  await page.getByTestId('register-password').fill('sup3rsecret-pass');
  await page.getByTestId('register-confirm').fill('sup3rsecret-pass');
  await page.getByTestId('register-submit').click();
  await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
  return email;
}

export const backendConfigured = Boolean(
  process.env.E2E_SUPABASE_URL && process.env.E2E_SUPABASE_ANON_KEY
);

export const aiConfigured = Boolean(
  process.env.E2E_API_KEY && backendConfigured
);

/**
 * Builds a small but fully valid PDF with `pages` simple text pages (correct
 * xref table, Helvetica text) — used by reader-mode and PDF ingestion tests.
 */
export function makePdfBuffer(pages = 3, title = 'E2E PDF Book'): Buffer {
  const sentence =
    'The discipline of attention turns reading into a practice you can actually keep. ';
  const objects: string[] = [];
  const fontObjNum = 3 + pages * 2;

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  const kids = Array.from({ length: pages }, (_, i) => `${3 + i * 2} 0 R`).join(' ');
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`;

  for (let i = 0; i < pages; i += 1) {
    const pageNum = 3 + i * 2;
    const contentNum = pageNum + 1;
    objects[pageNum] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${contentNum} 0 R ` +
      `/Resources << /Font << /F1 ${fontObjNum} 0 R >> >> >>`;
    const text = `Page ${i + 1} of ${title}. ${sentence.repeat(4)}`.replace(/[()\\]/g, ' ');
    objects[contentNum] =
      `<< /Length ${Buffer.byteLength(`BT /F1 14 Tf 72 720 Td (${text}) Tj ET`)} >>\nstream\nBT /F1 14 Tf 72 720 Td (${text}) Tj ET\nendstream`;
  }
  objects[fontObjNum] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let num = 1; num < objects.length; num += 1) {
    offsets[num] = Buffer.byteLength(body);
    body += `${num} 0 obj\n${objects[num]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(body);
  const size = objects.length; // one past the last object number
  body += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let num = 1; num < objects.length; num += 1) {
    body += `${String(offsets[num]).padStart(10, '0')} 00000 n \n`;
  }
  body += `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}
