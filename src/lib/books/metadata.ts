import { detectFormatFromName } from './formats';

export interface FileMeta {
  title: string;
  author: string | null;
}

/**
 * Best-effort metadata from the file name. Common conventions:
 * "Title.pdf", "Author - Title.pdf", "Author_Title.epub".
 * The user can always correct everything in the Edit dialog afterwards.
 */
export function metaFromFileName(fileName: string): FileMeta {
  const base = fileName
    .replace(/\.(pdf|epub)$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return { title: fileName, author: null };

  const dashParts = base.split(/\s+-\s+/);
  if (dashParts.length >= 2) {
    const candidate = dashParts[0].trim();
    const looksLikeName =
      candidate.length > 1 &&
      candidate.length <= 60 &&
      candidate.split(' ').length <= 6 &&
      !/\d{2,}/.test(candidate);
    if (looksLikeName) {
      return { title: dashParts.slice(1).join(' - ').trim(), author: candidate };
    }
  }
  return { title: base, author: null };
}
