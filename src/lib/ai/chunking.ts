import type { EpubChapterText } from '@/lib/books/epub-text';
import type { PdfPageText } from '@/lib/books/pdf-text';

export interface BookChunk {
  content: string;
  pageNumber: number | null;
  chapterIndex: number | null;
  chapterTitle: string | null;
}

const DEFAULT_CHUNK_CHARS = 1200;
const DEFAULT_OVERLAP_CHARS = 150;

/**
 * Chunk size and overlap are configurable (INGEST_CHUNK_SIZE,
 * INGEST_CHUNK_OVERLAP) so large books can be tuned without a code change.
 * Invalid values fall back to the defaults — never silently accepted as-is.
 */
export function getChunkConfig(): { targetChars: number; overlapChars: number } {
  const size = Number(process.env.INGEST_CHUNK_SIZE);
  const overlap = Number(process.env.INGEST_CHUNK_OVERLAP);
  const targetChars =
    Number.isFinite(size) && size >= 200 && size <= 4000 ? Math.floor(size) : DEFAULT_CHUNK_CHARS;
  const maxOverlap = Math.floor(targetChars / 2);
  const overlapChars =
    Number.isFinite(overlap) && overlap >= 0 && overlap <= maxOverlap
      ? Math.floor(overlap)
      : Math.min(DEFAULT_OVERLAP_CHARS, maxOverlap);
  return { targetChars, overlapChars };
}

/**
 * Split text into overlapping chunks on sentence boundaries. Keeps ~1200
 * characters per chunk — large enough for context, small enough for precise
 * retrieval, and well inside embedding input limits.
 */
function splitIntoChunks(text: string): string[] {
  const { targetChars: TARGET_CHUNK_CHARS, overlapChars: OVERLAP_CHARS } = getChunkConfig();
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  if (cleaned.length <= TARGET_CHUNK_CHARS) return [cleaned];

  const sentences = cleaned.match(/[^.!?…]+[.!?…]*\s*/g) ?? [cleaned];
  const chunks: string[] = [];
  let current = '';

  const pushCurrent = () => {
    const trimmed = current.trim();
    if (trimmed.length > 0) chunks.push(trimmed);
    current = '';
  };

  for (const sentence of sentences) {
    if (sentence.length > TARGET_CHUNK_CHARS) {
      pushCurrent();
      // Pathological run-on sentence: hard-split it.
      for (let i = 0; i < sentence.length; i += TARGET_CHUNK_CHARS - OVERLAP_CHARS) {
        chunks.push(sentence.slice(i, i + TARGET_CHUNK_CHARS).trim());
      }
      continue;
    }
    if (current.length + sentence.length > TARGET_CHUNK_CHARS) {
      pushCurrent();
      // Start the next chunk with a little overlap for continuity.
      const tail = chunks[chunks.length - 1] ?? '';
      if (tail.length > OVERLAP_CHARS) {
        current = `${tail.slice(-OVERLAP_CHARS)} `;
      }
    }
    current += sentence;
  }
  pushCurrent();
  return chunks.filter((chunk) => chunk.length > 20);
}

export function chunkPdfPages(pages: PdfPageText[]): BookChunk[] {
  const chunks: BookChunk[] = [];
  for (const page of pages) {
    if (!page.text) continue;
    for (const content of splitIntoChunks(page.text)) {
      chunks.push({
        content,
        pageNumber: page.page,
        chapterIndex: null,
        chapterTitle: null,
      });
    }
  }
  return chunks;
}

export function chunkEpubChapters(chapters: EpubChapterText[]): BookChunk[] {
  const chunks: BookChunk[] = [];
  for (const chapter of chapters) {
    for (const content of splitIntoChunks(chapter.text)) {
      chunks.push({
        content,
        pageNumber: null,
        chapterIndex: chapter.index,
        chapterTitle: chapter.title,
      });
    }
  }
  return chunks;
}

export function chunkPlainText(text: string): BookChunk[] {
  return splitIntoChunks(text).map((content) => ({
    content,
    pageNumber: null,
    chapterIndex: null,
    chapterTitle: null,
  }));
}
