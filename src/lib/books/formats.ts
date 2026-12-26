import { ApiError } from '@/lib/api';

export type DetectedFormat = 'pdf' | 'epub';

export function detectFormatFromName(fileName: string): DetectedFormat | null {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'pdf';
  if (lower.endsWith('.epub')) return 'epub';
  return null;
}

/**
 * Content-sniffing — never trust the client-supplied MIME type alone.
 * PDF files start with "%PDF-"; EPUB is a ZIP whose (uncompressed, first)
 * `mimetype` entry contains "application/epub+zip".
 */
export function validateFileContent(buffer: Buffer, format: DetectedFormat): void {
  if (format === 'pdf') {
    if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new ApiError(400, 'This file does not look like a valid PDF.', 'invalid_file');
    }
    return;
  }
  const head = buffer.subarray(0, 100).toString('latin1');
  if (!head.startsWith('PK') || !head.includes('application/epub+zip')) {
    throw new ApiError(400, 'This file does not look like a valid EPUB.', 'invalid_file');
  }
}
