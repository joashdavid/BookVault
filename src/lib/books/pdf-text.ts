/**
 * Server-side PDF text extraction using the pdf.js legacy build.
 * The dynamic import is typed through a local minimal interface so we do not
 * depend on how pdfjs-dist maps its own type definitions.
 */

interface PdfTextItem {
  str?: string;
}

interface PdfTextContent {
  items: PdfTextItem[];
}

interface PdfPageLike {
  getTextContent(): Promise<PdfTextContent>;
}

interface PdfDocLike {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageLike>;
  getMetadata?: () => Promise<{ info?: { Title?: string; Author?: string } }>;
  destroy?: () => Promise<void>;
}

interface PdfjsLike {
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDocLike> };
}

export interface PdfPageText {
  page: number;
  text: string;
}

export interface PdfExtraction {
  pages: PdfPageText[];
  pageCount: number;
  embeddedTitle: string | null;
  embeddedAuthor: string | null;
}

let pdfjsPromise: Promise<PdfjsLike> | null = null;

function loadPdfjs(): Promise<PdfjsLike> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs').then(
      (mod) => mod as unknown as PdfjsLike
    );
  }
  return pdfjsPromise;
}

/** Extract text page by page (keeps page numbers for precise AI citations). */
export async function extractPdf(buffer: Buffer, maxPages = 800): Promise<PdfExtraction> {
  const pdfjs = await loadPdfjs();
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: false,
  }).promise;

  const limit = Math.min(doc.numPages, maxPages);
  const pages: PdfPageText[] = [];

  for (let pageNumber = 1; pageNumber <= limit; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => (typeof item.str === 'string' ? item.str : ''))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    pages.push({ page: pageNumber, text });
  }

  let embeddedTitle: string | null = null;
  let embeddedAuthor: string | null = null;
  try {
    if (doc.getMetadata) {
      const meta = await doc.getMetadata();
      embeddedTitle = meta.info?.Title?.trim() || null;
      embeddedAuthor = meta.info?.Author?.trim() || null;
      // PDF producers frequently junk up the title field.
      if (embeddedTitle && embeddedTitle.length > 300) embeddedTitle = null;
    }
  } catch {
    // metadata is optional
  }

  await doc.destroy?.();
  return { pages, pageCount: doc.numPages, embeddedTitle, embeddedAuthor };
}
