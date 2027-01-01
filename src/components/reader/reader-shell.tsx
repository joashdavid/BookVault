'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  CheckCircle2,
  EllipsisVertical,
  Maximize,
  Minimize,
  NotebookPen,
  PanelBottomClose,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { AnnotationsPanel } from '@/components/reader/annotations-panel';
import { useReadingTracker } from '@/hooks/use-reading-tracker';
import type { BookFormat, BookNote, BookPosition, Bookmark } from '@/types';
import { cn } from '@/lib/utils';

// The two reader engines (pdf.js / epub.js) and the side panels are heavy —
// load each one only when its format is actually opened. This removes both
// engines from the shell's initial bundle and cuts reader first-load time.
const PdfReader = dynamic(
  () => import('@/components/reader/pdf-reader').then((m) => m.PdfReader),
  {
    ssr: false,
    loading: () => <ReaderEngineFallback label="Preparing PDF reader…" />,
  }
);
const EpubReader = dynamic(
  () => import('@/components/reader/epub-reader').then((m) => m.EpubReader),
  {
    ssr: false,
    loading: () => <ReaderEngineFallback label="Preparing EPUB reader…" />,
  }
);
const AiPanel = dynamic(() => import('@/components/reader/ai-panel').then((m) => m.AiPanel), {
  ssr: false,
  loading: () => <div className="p-4 text-sm text-muted-foreground">Loading…</div>,
});

function ReaderEngineFallback({ label }: { label: string }) {
  return (
    <div className="flex flex-1 items-center justify-center bg-neutral-200 text-sm text-muted-foreground dark:bg-neutral-950">
      <span className="flex items-center gap-2 rounded-full border bg-card px-4 py-2 shadow-sm">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        {label}
      </span>
    </div>
  );
}

export interface ReaderShellProps {
  book: { id: string; title: string; author: string | null };
  file: { id: string; format: BookFormat; pageCount: number | null };
  fileUrl: string;
  initialPosition: BookPosition | null;
  initialPercent: number;
  initialStatus: 'not_started' | 'reading' | 'completed';
  initialBookmarks: Bookmark[];
  initialNotes: BookNote[];
  aiConfigured: boolean;
  readingMode: 'single' | 'continuous';
  backHref: string;
}

type Panel = 'none' | 'annotations' | 'ai';

interface PendingProgress {
  position: BookPosition;
  percent: number;
  status: 'reading' | 'completed';
}

/**
 * Reading workspace: format-specific reader + annotation/AI side panels +
 * progress persistence.
 *
 * Position changes are debounced (800 ms) then POSTed; the pending position
 * is flushed with `keepalive` on unmount and `pagehide`, so the exact last
 * page survives even when the user closes the reader immediately after
 * turning a page. The 60 s reading-time heartbeat carries the latest
 * position too (see useReadingTracker) so it can never wipe the saved page.
 */
export function ReaderShell({
  book,
  file,
  fileUrl,
  initialPosition,
  initialPercent,
  initialStatus,
  initialBookmarks,
  initialNotes,
  aiConfigured,
  readingMode,
  backHref,
}: ReaderShellProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [panel, setPanel] = useState<Panel>('none');
  const [fullscreen, setFullscreen] = useState(false);
  const [immersive, setImmersive] = useState(false); // iOS fallback "fullscreen"
  const [mode, setMode] = useState<'single' | 'continuous'>(readingMode);

  // Persist the reading-mode choice on the profile so it survives reloads.
  const changeMode = useCallback(
    (next: 'single' | 'continuous') => {
      setMode(next);
      void fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ readingMode: next }),
      }).catch(() => undefined);
    },
    []
  );

  const [position, setPosition] = useState<BookPosition | null>(initialPosition);
  const [percent, setPercent] = useState(initialPercent);
  const [status, setStatus] = useState(initialStatus);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>(initialBookmarks);
  const [notes, setNotes] = useState<BookNote[]>(initialNotes);
  const [chromeVisible, setChromeVisible] = useState(true);

  // ── Progress persistence ────────────────────────────────────────────────────
  const statusRef = useRef<'reading' | 'completed'>(
    initialStatus === 'completed' ? 'completed' : 'reading'
  );
  const positionRef = useRef<{ position: BookPosition; percent: number }>({
    position: initialPosition ?? ({} as BookPosition),
    percent: initialPercent,
  });
  const pendingRef = useRef<PendingProgress | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const commitProgress = useCallback(
    (payload: PendingProgress) => {
      void fetch('/api/reading-progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          bookId: book.id,
          bookFileId: file.id,
          position: payload.position,
          progressPercent: payload.percent,
          status: payload.status,
        }),
      }).catch(() => undefined);
    },
    [book.id, file.id]
  );

  /** Debounced position save from the active reader. */
  const savePosition = useCallback(
    (nextPosition: BookPosition, nextPercent: number) => {
      setPosition(nextPosition);
      setPercent(nextPercent);
      positionRef.current = { position: nextPosition, percent: nextPercent };
      const statusNow = statusRef.current;
      pendingRef.current = { position: nextPosition, percent: nextPercent, status: statusNow };
      if (saveTimerRef.current != null) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        const payload = pendingRef.current;
        pendingRef.current = null;
        if (payload) commitProgress(payload);
      }, 800);
    },
    [commitProgress]
  );

  // Flush a pending (debounced) position save when the reader goes away —
  // covers back-navigation, tab close and reload.
  useEffect(() => {
    const flushPending = () => {
      if (saveTimerRef.current != null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const payload = pendingRef.current;
      pendingRef.current = null;
      if (payload) commitProgress(payload);
    };
    window.addEventListener('pagehide', flushPending);
    return () => {
      window.removeEventListener('pagehide', flushPending);
      flushPending();
    };
  }, [commitProgress]);

  // The reading-time heartbeat refreshes the latest position as well.
  useReadingTracker(book.id, file.id, () => ({
    position: positionRef.current.position,
    percent: positionRef.current.percent,
    status: statusRef.current,
  }));

  const markCompleted = useCallback(() => {
    setStatus('completed');
    statusRef.current = 'completed';
    positionRef.current = {
      position: positionRef.current.position,
      percent: 100,
    };
    void fetch('/api/reading-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookId: book.id,
        bookFileId: file.id,
        position: positionRef.current.position,
        progressPercent: 100,
        status: 'completed',
      }),
    })
      .then(() => toast.success('Marked as completed'))
      .catch(() => toast.error('Could not update status'));
  }, [book.id, file.id]);

  // ── Fullscreen (native where supported, immersive fallback on iOS) ─────────
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    const onWebKitChange = () =>
      setFullscreen(Boolean((document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onWebKitChange);
    // Already fullscreen (e.g. rotating orientation)? Sync the icon.
    if (
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement
    ) {
      setFullscreen(true);
    }
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onWebKitChange);
    };
  }, []);

  const supportsNativeFullscreen = useCallback(() => {
    const element = containerRef.current as (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> }) | null;
    return Boolean(
      document.fullscreenEnabled ||
        typeof element?.requestFullscreen === 'function' ||
        typeof element?.webkitRequestFullscreen === 'function'
    );
  }, []);

  const exitFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => undefined);
      return;
    }
    const doc = document as Document & { webkitExitFullscreen?: () => void };
    if (doc.webkitExitFullscreen && (doc as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement) {
      doc.webkitExitFullscreen();
      return;
    }
    setImmersive(false);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element }).webkitFullscreenElement
    ) {
      exitFullscreen();
      return;
    }
    const element = containerRef.current as
      | (HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void })
      | null;
    if (!element) return;
    if (typeof element.requestFullscreen === 'function' && document.fullscreenEnabled !== false) {
      element.requestFullscreen().catch(() => {
        toast.error('Fullscreen is not available here');
      });
      return;
    }
    if (typeof element.webkitRequestFullscreen === 'function') {
      try {
        element.webkitRequestFullscreen();
        return;
      } catch {
        // fall through to immersive mode
      }
    }
    // iOS Safari (iPhone): no element fullscreen — use an immersive overlay.
    if (!supportsNativeFullscreen()) {
      setImmersive(true);
    } else {
      toast.error('Fullscreen is not available here');
    }
  }, [exitFullscreen, supportsNativeFullscreen]);

  // Fullscreen can also be requested from the PDF toolbar via this event.
  useEffect(() => {
    const handler = () => toggleFullscreen();
    window.addEventListener('bookvault:toggle-fullscreen', handler);
    return () => window.removeEventListener('bookvault:toggle-fullscreen', handler);
  }, [toggleFullscreen]);

  // Immersive mode escapes: browser back button and Escape.
  useEffect(() => {
    if (!immersive) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setImmersive(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [immersive]);

  const toggleChrome = () => setChromeVisible((value) => !value);

  const addBookmark = useCallback(
    async (payload: { label: string; pageNumber?: number | null; cfi?: string | null; chapterTitle?: string | null }) => {
      try {
        const response = await fetch('/api/bookmarks', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bookId: book.id, ...payload }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error?.message ?? 'Could not save bookmark');
        setBookmarks((current) => [...current, result.data]);
        toast.success('Bookmark saved');
        setPanel('annotations');
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not save bookmark');
      }
    },
    [book.id]
  );

  const addNote = useCallback(
    async (payload: {
      content: string;
      pageNumber?: number | null;
      cfi?: string | null;
      locationLabel?: string | null;
      highlightText?: string | null;
      color?: BookNote['color'];
    }) => {
      try {
        const response = await fetch('/api/notes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookId: book.id,
            color: 'yellow',
            ...payload,
          }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result?.error?.message ?? 'Could not save note');
        setNotes((current) => [...current, result.data]);
        toast.success('Note saved');
        return result.data as BookNote;
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not save note');
        return null;
      }
    },
    [book.id]
  );

  const deleteBookmark = useCallback(async (bookmarkId: string) => {
    try {
      const response = await fetch(`/api/bookmarks/${bookmarkId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Delete failed');
      setBookmarks((current) => current.filter((bookmark) => bookmark.id !== bookmarkId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    }
  }, []);

  const deleteNote = useCallback(async (noteId: string) => {
    try {
      const response = await fetch(`/api/notes/${noteId}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Delete failed');
      setNotes((current) => current.filter((note) => note.id !== noteId));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    }
  }, []);

  const bookmarkForCurrent = useMemo(() => {
    if (position && 'page' in position) {
      return bookmarks.find((bookmark) => bookmark.page_number === position.page);
    }
    if (position && 'cfi' in position && position.cfi) {
      return bookmarks.find((bookmark) => bookmark.cfi === position.cfi);
    }
    return undefined;
  }, [bookmarks, position]);

  const addBookmarkHere = useCallback(() => {
    void addBookmark({
      label: bookmarkForCurrent ? bookmarkForCurrent.label : `Bookmark · ${describePosition(position)}`,
      pageNumber: position && 'page' in position ? position.page : null,
      cfi: position && 'cfi' in position ? (position.cfi ?? null) : null,
      chapterTitle:
        position && 'chapterTitle' in position ? (position.chapterTitle as string | null) ?? null : null,
    });
  }, [addBookmark, bookmarkForCurrent, position]);

  return (
    <div
      ref={containerRef}
      className={cn(
        // Negative margins exactly cancel the dashboard main's padding
        // (px-4 py-6 / md:px-8 py-8) so the reader is full-bleed.
        '-mx-4 -my-6 flex flex-col md:-m-8',
        fullscreen || immersive
          ? // Fullscreen/immersive: hard viewport lock.
            'h-dvh overflow-hidden bg-card'
          : // Fixed height = the reading viewport is the scroll boundary.
            // (min-height would let the inner viewer grow to the document's
            // full height and break continuous scroll + virtualization.)
            'h-[calc(100dvh-3.5rem)] overflow-hidden'
      )}
      data-testid="reader-container"
      data-immersive={immersive ? 'true' : undefined}
    >
      {immersive ? (
        <div className="pointer-events-none fixed inset-0 z-[60]">
          <button
            className="pointer-events-auto absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full border bg-card/90 px-4 py-2 text-xs shadow-lg"
            onClick={exitFullscreen}
            data-testid="reader-exit-immersive"
          >
            Exit full screen
          </button>
        </div>
      ) : null}

      {/* Header */}
      {chromeVisible ? (
        <header className="flex min-h-12 items-center gap-1.5 border-b bg-card px-2 py-2 sm:gap-2 sm:px-3">
          {!fullscreen && !immersive ? (
            <Button asChild variant="ghost" size="icon" aria-label="Back" data-testid="reader-back">
              <Link href={backHref}>
                <ArrowLeft />
              </Link>
            </Button>
          ) : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{book.title}</p>
            {!fullscreen && !immersive ? (
              <p className="truncate text-xs text-muted-foreground">{book.author ?? 'Unknown author'}</p>
            ) : null}
          </div>

          {/* Compact overflow menu on small screens keeps the bar uncluttered. */}
          <div className="sm:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-10 w-10"
                  aria-label="More reading options"
                  data-testid="reader-more-menu"
                >
                  <EllipsisVertical />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onClick={addBookmarkHere} data-testid="menu-bookmark-add">
                  <BookmarkIcon className={cn('h-4 w-4', bookmarkForCurrent && 'fill-current')} />
                  Add bookmark
                </DropdownMenuItem>
                <DropdownMenuItem onClick={markCompleted} disabled={status === 'completed'}>
                  <CheckCircle2 className="h-4 w-4" />
                  {status === 'completed' ? 'Completed' : 'Mark completed'}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={() => setPanel(panel === 'annotations' ? 'none' : 'annotations')}
                >
                  <NotebookPen className="h-4 w-4" /> Notes & bookmarks
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => setPanel(panel === 'ai' ? 'none' : 'ai')}
                  disabled={!aiConfigured}
                  title={aiConfigured ? 'Ask the AI about this book' : 'AI is not configured on the server'}
                >
                  <Sparkles className="h-4 w-4" /> Ask AI
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={toggleFullscreen}>
                  {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                  {fullscreen ? 'Exit full screen' : 'Full screen'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={toggleChrome}>
                  <PanelBottomClose className="h-4 w-4" /> Hide controls
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="hidden sm:block">
            <HeaderActionsInline
              bookmarkActive={Boolean(bookmarkForCurrent)}
              addBookmarkHere={addBookmarkHere}
              markCompleted={markCompleted}
              status={status}
              panel={panel}
              setPanel={setPanel}
              aiConfigured={aiConfigured}
              toggleFullscreen={toggleFullscreen}
              fullscreen={fullscreen}
              toggleChrome={toggleChrome}
            />
          </div>
        </header>
      ) : (
        <button
          className="absolute left-1/2 top-2 z-40 -translate-x-1/2 rounded-full border bg-card/90 px-3 py-2 text-xs shadow"
          onClick={toggleChrome}
        >
          Show controls
        </button>
      )}

      {/* Body */}
      <div className="flex min-h-0 min-w-0 flex-1">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden reader-surface">
          {file.format === 'pdf' ? (
            <PdfReader
              fileUrl={fileUrl}
              initialPage={position && 'page' in position ? (position.page ?? 1) : 1}
              initialScale={position && 'scale' in position && position.scale ? position.scale : 1}
              initialFitMode={position && 'fit' in position ? position.fit : undefined}
              pageCountHint={file.pageCount}
              mode={mode}
              onModeChange={changeMode}
              onPositionChange={(page, totalPages, scale, fraction, fit) => {
                savePosition(
                  { type: 'pdf', page, scale, fit, fraction },
                  totalPages > 0
                    ? Math.min(100, Math.max(0, ((page - 1 + (fraction ?? 0)) / totalPages) * 100))
                    : 0
                );
              }}
            />
          ) : (
            <EpubReader
              fileUrl={fileUrl}
              initialCfi={position && 'cfi' in position ? position.cfi : undefined}
              onPositionChange={(cfi, nextPercent, spineIndex, href) => {
                savePosition({ type: 'epub', cfi, spineIndex, href }, nextPercent);
              }}
              onAddHighlight={async (cfiRange, text) => {
                const note = await addNote({
                  content: text.slice(0, 2000),
                  cfi: cfiRange,
                  locationLabel: 'Highlight',
                  highlightText: text.slice(0, 2000),
                });
                return Boolean(note);
              }}
              onAddBookmark={(cfi, chapterTitle) =>
                addBookmark({ label: `Bookmark · ${chapterTitle ?? 'Section'}`, cfi, chapterTitle })
              }
            />
          )}
        </div>

        {panel !== 'none' ? (
          <aside className="hidden w-[360px] shrink-0 border-l bg-card md:block">
            {panel === 'annotations' ? (
              <AnnotationsPanel
                bookmarks={bookmarks}
                notes={notes}
                onDeleteBookmark={deleteBookmark}
                onDeleteNote={deleteNote}
                onAddNote={async (content, color) => {
                  await addNote({
                    content,
                    color,
                    pageNumber: position && 'page' in position ? position.page : null,
                    cfi: position && 'cfi' in position ? (position.cfi ?? null) : null,
                    locationLabel: describePosition(position),
                  });
                }}
              />
            ) : (
              <AiPanel bookId={book.id} bookTitle={book.title} onJump={(target) => {
                if (target.pageNumber && file.format === 'pdf') {
                  window.dispatchEvent(new CustomEvent('bookvault:goto-page', { detail: target.pageNumber }));
                }
              }} />
            )}
          </aside>
        ) : null}
      </div>

      {/* Mobile panels render as overlay */}
      {panel !== 'none' ? (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setPanel('none')} />
          <div className="absolute inset-y-0 right-0 w-[88%] max-w-sm border-l bg-card shadow-xl">
            {panel === 'annotations' ? (
              <AnnotationsPanel
                bookmarks={bookmarks}
                notes={notes}
                onDeleteBookmark={deleteBookmark}
                onDeleteNote={deleteNote}
                onAddNote={async (content, color) => {
                  await addNote({
                    content,
                    color,
                    pageNumber: position && 'page' in position ? position.page : null,
                    cfi: position && 'cfi' in position ? (position.cfi ?? null) : null,
                    locationLabel: describePosition(position),
                  });
                }}
              />
            ) : (
              <AiPanel bookId={book.id} bookTitle={book.title} />
            )}
          </div>
        </div>
      ) : null}

      {/* progress footer */}
      {chromeVisible && !immersive ? (
        <footer className="flex shrink-0 items-center gap-2 border-t bg-card px-2 py-1.5 text-xs text-muted-foreground sm:gap-3 sm:px-3">
          <span className="capitalize">{status.replace('_', ' ')}</span>
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-secondary">
            <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </div>
          <span data-testid="reader-progress-label">{Math.round(percent)}%</span>
        </footer>
      ) : null}
    </div>
  );
}

interface HeaderActionsInlineProps {
  bookmarkActive: boolean;
  addBookmarkHere: () => void;
  markCompleted: () => void;
  status: 'not_started' | 'reading' | 'completed';
  panel: Panel;
  setPanel: (panel: Panel) => void;
  aiConfigured: boolean;
  toggleFullscreen: () => void;
  fullscreen: boolean;
  toggleChrome: () => void;
}

function HeaderActionsInline({
  bookmarkActive,
  addBookmarkHere,
  markCompleted,
  status,
  panel,
  setPanel,
  aiConfigured,
  toggleFullscreen,
  fullscreen,
  toggleChrome,
}: HeaderActionsInlineProps) {
  return (
    <div className="flex items-center gap-1.5">
      <Button
        variant="outline"
        size="sm"
        onClick={addBookmarkHere}
        data-testid="bookmark-add-button"
      >
        <BookmarkIcon className={cn('h-4 w-4', bookmarkActive && 'fill-current')} />
        <span className="hidden md:inline">Bookmark</span>
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={markCompleted}
        disabled={status === 'completed'}
        className="px-2 text-xs sm:px-3 sm:text-sm"
      >
        {status === 'completed' ? (
          'Done ✓'
        ) : (
          <>
            <span className="hidden md:inline">Mark completed</span>
            <span className="md:hidden">
              <CheckCircle2 className="h-4 w-4" />
            </span>
          </>
        )}
      </Button>
      <div className="mx-1 h-6 w-px bg-border" aria-hidden="true" />
      <Button
        variant={panel === 'annotations' ? 'secondary' : 'ghost'}
        size="sm"
        onClick={() => setPanel(panel === 'annotations' ? 'none' : 'annotations')}
        data-testid="annotations-toggle"
      >
        <NotebookPen className="h-4 w-4" /> <span className="hidden md:inline">Notes</span>
      </Button>
      <Button
        variant={panel === 'ai' ? 'secondary' : 'ghost'}
        size="sm"
        onClick={() => setPanel(panel === 'ai' ? 'none' : 'ai')}
        disabled={!aiConfigured}
        title={aiConfigured ? 'Ask the AI about this book' : 'AI is not configured on the server'}
        data-testid="ai-toggle"
      >
        <Sparkles className="h-4 w-4" /> <span className="hidden md:inline">Ask AI</span>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-9 w-9 shrink-0"
        onClick={toggleFullscreen}
        aria-label="Toggle fullscreen"
        data-testid="reader-fullscreen"
      >
        {fullscreen ? <Minimize /> : <Maximize />}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-9 w-9 shrink-0"
        onClick={toggleChrome}
        aria-label="Hide controls"
        data-testid="reader-hide-chrome"
      >
        <PanelBottomClose />
      </Button>
    </div>
  );
}

function describePosition(position: BookPosition | null): string {
  if (!position) return 'current position';
  if ('page' in position && typeof position.page === 'number') return `p. ${position.page}`;
  if ('chapterTitle' in position && position.chapterTitle) return String(position.chapterTitle);
  return 'current position';
}
