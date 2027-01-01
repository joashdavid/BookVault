/**
 * Generates a book-cover JPEG from the first page of a PDF, entirely in the
 * browser (same pdfjs build and worker the reader uses).
 *
 * Used in two places:
 *   1. Upload time — a freshly uploaded PDF gets its cover generated from the
 *      file already in memory (no extra download).
 *   2. Library backfill — existing PDFs without a cover are rendered one at a
 *      time in the background.
 *
 * The result lands in the private `book-covers` bucket and is referenced via
 * `books.cover_path`, exactly like the covers attached through the edit
 * dialog and the Discover importer — so every view that renders `BookCover`
 * with a signed URL picks it up automatically.
 *
 * EPUBs are intentionally not covered (no first-page renderer); they keep
 * the generated gradient placeholder.
 */

const TARGET_WIDTH = 600;
const JPEG_QUALITY = 0.82;

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;

async function loadPdfjs(): Promise<typeof import('pdfjs-dist')> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((pdfjs) => {
      // Same worker asset the reader uses (copied to /public by postinstall).
      pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

/**
 * Renders page 1 of the given PDF bytes onto an offscreen canvas and returns
 * a JPEG blob. Returns null (never throws) when the document cannot be
 * opened or rendered — the caller just keeps the placeholder cover.
 */
export async function generatePdfCoverBlob(data: ArrayBuffer): Promise<Blob | null> {
  if (typeof document === 'undefined' || typeof window === 'undefined') return null;

  let pdf: Awaited<ReturnType<typeof import('pdfjs-dist').getDocument>['promise']> | null = null;
  try {
    const pdfjs = await loadPdfjs();
    // pdfjs transfers the buffer to its worker — hand it a private copy.
    pdf = await pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) }).promise;

    const page = await pdf.getPage(1);
    const base = page.getViewport({ scale: 1 });
    if (base.width <= 0 || base.height <= 0) return null;

    const scale = TARGET_WIDTH / base.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const context = canvas.getContext('2d');
    if (!context) return null;

    // White base so PDFs with transparent backgrounds don't turn black in JPEG.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: context, viewport }).promise;

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((result) => resolve(result), 'image/jpeg', JPEG_QUALITY);
    });
    return blob;
  } catch (error) {
    console.warn('[pdf-cover] first-page rendering failed:', error);
    return null;
  } finally {
    try {
      await pdf?.destroy();
    } catch {
      // ignore teardown issues
    }
  }
}

/**
 * Convenience wrapper for a browser File (upload path).
 */
export async function generatePdfCoverBlobFromFile(file: File): Promise<Blob | null> {
  if (typeof file === 'undefined') return null;
  const buffer = await file.arrayBuffer();
  return generatePdfCoverBlob(buffer);
}
