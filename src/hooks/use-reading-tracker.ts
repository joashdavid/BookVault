'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * Tracks active reading time and flushes it to /api/reading-progress as a
 * secondsDelta heartbeat (60 s while the tab is visible; flushed early when
 * the tab is hidden or the reader unmounts). Position saves are handled by
 * the format-specific readers; this hook only handles the time dimension.
 */
export function useReadingTracker(bookId: string, bookFileId: string | null) {
  const secondsRef = useRef(0);

  const flush = useCallback(
    async (seconds: number) => {
      if (seconds <= 0) return;
      secondsRef.current = 0;
      try {
        await fetch('/api/reading-progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({ bookId, bookFileId, secondsDelta: seconds, position: {} }),
        });
      } catch {
        // a lost heartbeat is acceptable; the next one re-accumulates
      }
    },
    [bookId, bookFileId]
  );

  useEffect(() => {
    const TICK = 60;
    secondsRef.current = 0;

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        secondsRef.current += TICK;
        void flush(secondsRef.current);
      }
    }, TICK * 1000);

    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && secondsRef.current > 0) {
        void flush(secondsRef.current);
      }
    };
    const onUnload = () => {
      if (secondsRef.current > 0) {
        void flush(secondsRef.current);
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onUnload);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onUnload);
      if (secondsRef.current > 0) {
        void flush(secondsRef.current);
      }
    };
  }, [flush]);

  return { flush };
}
