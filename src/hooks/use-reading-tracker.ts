'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { BookPosition } from '@/types';

export interface TrackedPosition {
  position?: BookPosition;
  percent?: number;
  status?: 'reading' | 'completed' | 'not_started';
}

/**
 * Tracks active reading time and flushes it to /api/reading-progress as a
 * secondsDelta heartbeat (60 s while the tab is visible; flushed early when
 * the tab is hidden or the reader unmounts).
 *
 * The heartbeat ALSO carries the latest saved position + percent via the
 * `getPosition` getter. This matters: the upsert RPC overwrites the stored
 * position with whatever the request contains, so an empty `{}` heartbeat
 * would wipe the user's saved page every 60 s. Sending the real position
 * instead keeps the saved page in sync even when the reader is closed right
 * after a heartbeat.
 */
export function useReadingTracker(
  bookId: string,
  bookFileId: string | null,
  getPosition?: () => TrackedPosition | null
) {
  const secondsRef = useRef(0);
  const getPositionRef = useRef(getPosition);
  useEffect(() => {
    getPositionRef.current = getPosition;
  }, [getPosition]);

  const flush = useCallback(
    async (seconds: number) => {
      if (seconds <= 0) return;
      secondsRef.current = 0;
      const tracked = getPositionRef.current?.() ?? null;
      try {
        await fetch('/api/reading-progress', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: true,
          body: JSON.stringify({
            bookId,
            bookFileId,
            secondsDelta: seconds,
            // Never send an empty position — it would erase the saved page.
            position: tracked?.position ?? undefined,
            progressPercent: tracked?.percent ?? undefined,
            status: tracked?.status ?? undefined,
          }),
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
