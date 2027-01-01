'use client';

import { useEffect, useState } from 'react';
import { ReaderShell } from '@/components/reader/reader-shell';

/**
 * QA HARNESS — development-only reader test bench.
 *
 * Renders the REAL ReaderShell + PdfReader with the bundled stress-test PDF
 * (public/test-fixtures/stress-220.pdf, 220 mixed-ratio pages). Reading
 * progress / profile / bookmark API calls are intercepted and persisted to
 * localStorage so the full save → reload → restore path is testable without
 * a Supabase backend. Not linked from navigation; the production reader at
 * /reader/[bookId] is unaffected.
 *
 * Query params:
 *   ?mode=single|continuous   initial reading mode (default: continuous)
 *   ?page=N                   initial saved page (simulates DB restore)
 *   ?scale=N                  initial zoom multiplier
 *   ?fit=width|page|actual    initial fit mode
 *   ?reset=1                  clear the harness's saved progress first
 */

const STORAGE_KEY = 'bookvault.reader-dev.progress';

type StoredProgress = {
  position?: Record<string, unknown>;
  progressPercent?: number;
  bookFileId?: string;
  status?: string;
};

export default function ReaderDevPage() {
  const [ready, setReady] = useState(false);
  const [initial, setInitial] = useState<StoredProgress>({});

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('reset')) {
      window.localStorage.removeItem(STORAGE_KEY);
    }

    // ── Intercept the progress/profile APIs with a localStorage backend ──
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof Request
            ? input.url
            : String(input);

      if (url.includes('/api/reading-progress')) {
        try {
          const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
          const store: StoredProgress = JSON.parse(
            window.localStorage.getItem(STORAGE_KEY) ?? '{}'
          ) as StoredProgress;
          const position = body.position as Record<string, unknown> | undefined;
          if (position && Object.keys(position).length > 0) {
            store.position = position;
          }
          if (body.bookFileId) store.bookFileId = String(body.bookFileId);
          if (typeof body.progressPercent === 'number') {
            store.progressPercent = body.progressPercent;
          }
          if (typeof body.status === 'string' && body.status !== 'not_started') {
            store.status = body.status;
          }
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
        } catch {
          // harness-only; ignore
        }
        return new Response(JSON.stringify({ data: { saved: true } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/api/profile')) {
        const mode = params.get('mode') ?? 'continuous';
        return new Response(JSON.stringify({ data: { reading_mode: mode } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.includes('/api/bookmarks') || url.includes('/api/notes')) {
        return new Response(JSON.stringify({ error: { message: 'QA harness: not available' } }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return originalFetch(input as RequestInfo, init);
    };

    // ── Seed the initial position: ?page=N wins, else stored progress ──
    const stored = (() => {
      try {
        return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as StoredProgress;
      } catch {
        return {} as StoredProgress;
      }
    })();

    const pageParam = params.get('page');
    const scaleParam = params.get('scale');
    const fitParam = params.get('fit');

    const seeded: StoredProgress = { ...stored };
    if (pageParam) {
      seeded.position = {
        type: 'pdf',
        page: Math.max(1, Number(pageParam)),
        ...(scaleParam ? { scale: Number(scaleParam) } : {}),
        ...(fitParam ? { fit: fitParam } : {}),
      };
    } else if (!seeded.position) {
      seeded.position = { type: 'pdf', page: 1 };
    }

    setInitial(seeded);
    setReady(true);
  }, []);

  if (!ready) {
    return (
      <div className="flex h-dvh items-center justify-center text-sm text-muted-foreground">
        Loading QA harness…
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      {/* Same geometry as the production dashboard shell: 56px sticky header. */}
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-4 backdrop-blur">
        <span className="text-sm font-semibold">Reader QA bench</span>
        <span className="text-xs text-muted-foreground">220-page mixed-ratio fixture · progress APIs → localStorage</span>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-8 md:py-8">
        <ReaderShell
          book={{ id: 'dev-book-0000', title: 'Reader QA — 220-page stress fixture', author: 'BookVault QA' }}
          file={{ id: 'dev-file-0000', format: 'pdf', pageCount: 220 }}
          fileUrl="/test-fixtures/stress-220.pdf"
          initialPosition={(initial.position ?? { type: 'pdf', page: 1 }) as never}
          initialPercent={initial.progressPercent ?? 0}
          initialStatus={(initial.status as 'reading' | 'not_started' | 'completed') ?? 'reading'}
          initialBookmarks={[]}
          initialNotes={[]}
          aiConfigured={false}
          readingMode="continuous"
          backHref="/reader-dev"
        />
      </main>
    </div>
  );
}
