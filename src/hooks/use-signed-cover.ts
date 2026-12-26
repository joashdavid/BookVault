'use client';

import { useEffect, useState } from 'react';

interface CoverCacheEntry {
  url: string | null;
  path: string | null;
}

const cache = new Map<string, CoverCacheEntry>();

/**
 * Resolves a short-lived signed URL for a private cover object.
 * Signed URLs expire, so they are fetched (and cached) per visible mount.
 */
export function useSignedCover(
  bookId: string,
  coverPath: string | null
): { url: string | null; loading: boolean } {
  const entry = coverPath ? cache.get(`${bookId}:${coverPath}`) : undefined;
  const [state, setState] = useState<CoverCacheEntry>(
    entry ?? { url: coverPath ? null : null, path: coverPath }
  );
  const [loading, setLoading] = useState(Boolean(coverPath) && !entry);

  useEffect(() => {
    let active = true;
    if (!coverPath) {
      setState({ url: null, path: null });
      setLoading(false);
      return;
    }
    const key = `${bookId}:${coverPath}`;
    const cached = cache.get(key);
    if (cached) {
      setState(cached);
      setLoading(false);
      return;
    }
    setLoading(true);
    fetch(`/api/books/${bookId}/cover`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('cover fetch failed'))))
      .then((payload) => {
        const next = { url: (payload?.data?.url as string | null) ?? null, path: coverPath };
        cache.set(key, next);
        if (active) setState(next);
      })
      .catch(() => {
        const next = { url: null, path: coverPath };
        if (active) setState(next);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookId, coverPath]);

  return { url: state.url, loading };
}
