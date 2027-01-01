'use client';

import { useEffect, useRef } from 'react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
import { generatePdfCoverBlob } from '@/lib/books/pdf-cover';

/** Books already attempted in this browser session (success or failure). */
const attempted = new Set<string>();

/**
 * Backfills covers for existing PDF books.
 *
 * Given the ids of PDF books that have no `cover_path`, this downloads each
 * PDF one at a time, renders its first page in the browser (see
 * `lib/books/pdf-cover.ts`), stores the JPEG in the private `book-covers`
 * bucket and registers it via POST /api/books/[bookId]/cover — the exact
 * same pipeline the edit dialog and the upload flow use.
 *
 * Safety rails:
 *   - Strictly sequential with a short gap between books, so the queue never
 *     competes with the reader or saturates the connection.
 *   - Every id is attempted at most once per browser session (module-level
 *     set), so revisiting the page never re-downloads anything.
 *   - Failures are silent (console.warn): the book simply keeps its
 *     gradient placeholder and can be retried on a later session.
 *   - `onBookCovered` hands the host page the book id and the freshly
 *     registered `cover_path`, so real covers appear without a manual
 *     reload — and WITHOUT the host refetching its whole list (a refetch
 *     would reset Load More pagination back to the first page).
 */
export function useCoverBackfill(
  bookIds: string[],
  onBookCovered: (bookId: string, coverPath: string) => void
) {
  const onBookCoveredRef = useRef(onBookCovered);
  const pendingKey = bookIds.filter((id) => !attempted.has(id)).join(',');

  useEffect(() => {
    onBookCoveredRef.current = onBookCovered;
  }, [onBookCovered]);

  useEffect(() => {
    const queue = pendingKey ? pendingKey.split(',') : [];
    if (queue.length === 0) return;

    let cancelled = false;
    const timers: number[] = [];

    const run = async () => {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData.user?.id;
      if (!uid || cancelled) return;

      toast.loading(
        `Generating covers for ${queue.length} ${queue.length === 1 ? 'book' : 'books'}…`,
        { id: 'cover-backfill', duration: Infinity }
      );

      let done = 0;
      for (const bookId of queue) {
        if (cancelled) return;
        // Mark attempted up-front: a corrupt PDF must not be retried forever.
        attempted.add(bookId);
        try {
          const fileResponse = await fetch(`/api/books/${bookId}/file`);
          if (!fileResponse.ok) throw new Error('file url unavailable');
          const filePayload = await fileResponse.json();
          const fileUrl: string | null = filePayload?.data?.url ?? null;
          if (!fileUrl) throw new Error('no file url');

          const pdfResponse = await fetch(fileUrl);
          if (!pdfResponse.ok) throw new Error('pdf download failed');
          const buffer = await pdfResponse.arrayBuffer();

          const blob = await generatePdfCoverBlob(buffer);
          if (!blob) throw new Error('cover render failed');

          const coverPath = `${uid}/${bookId}/cover-${Date.now()}.jpg`;
          const { error: uploadError } = await supabase.storage
            .from('book-covers')
            .upload(coverPath, blob, { contentType: 'image/jpeg', upsert: true });
          if (uploadError) throw new Error(uploadError.message);

          const registerResponse = await fetch(`/api/books/${bookId}/cover`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ coverPath }),
          });
          if (!registerResponse.ok) throw new Error('cover registration failed');

          done += 1;
          onBookCoveredRef.current(bookId, coverPath);
        } catch (error) {
          console.warn('[covers] backfill failed for book', bookId, error);
        }

        // Polite gap between downloads keeps the UI perfectly responsive.
        await new Promise<void>((resolve) => {
          timers.push(window.setTimeout(resolve, 400));
        });
      }

      if (!cancelled) {
        if (done > 0) {
          toast.success(
            `Covers generated for ${done} ${done === 1 ? 'book' : 'books'}`,
            { id: 'cover-backfill' }
          );
        } else {
          toast.dismiss('cover-backfill');
        }
      }
    };

    // Let the page finish its own loading first.
    const start = window.setTimeout(() => {
      void run();
    }, 1500);
    timers.push(start);

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
    // pendingKey is the stable identity of the pending queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingKey]);
}
