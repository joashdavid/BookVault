'use client';

import { BookCover } from '@/components/shared/book-cover';
import { useSignedCover } from '@/hooks/use-signed-cover';

interface AutoBookCoverProps {
  /** Book id — used to resolve the signed cover URL. */
  bookId: string;
  /** `books.cover_path` — when set, the real cover image is shown. */
  coverPath?: string | null;
  seed: string;
  title: string;
  author?: string | null;
  className?: string;
}

/**
 * Drop-in `BookCover` that resolves the signed URL of the book's real cover
 * when one exists (PDF first page or an attached image) and otherwise falls
 * back to the deterministic gradient placeholder. Usable from server
 * components — the signed-URL fetch happens in the client layer.
 */
export function AutoBookCover({ bookId, coverPath, seed, title, author, className }: AutoBookCoverProps) {
  const { url } = useSignedCover(bookId, coverPath ?? null);
  return <BookCover seed={seed} title={title} author={author} src={url} className={className} />;
}
