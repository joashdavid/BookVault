'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  Maximize,
  Minimize,
  NotebookPen,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { PdfReader } from '@/components/reader/pdf-reader';
import { EpubReader } from '@/components/reader/epub-reader';
import { AnnotationsPanel } from '@/components/reader/annotations-panel';
import { AiPanel } from '@/components/reader/ai-panel';
import { useReadingTracker } from '@/hooks/use-reading-tracker';
import type { BookFormat, BookNote, BookPosition, Bookmark } from '@/types';
import { cn } from '@/lib/utils';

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

/**
 * Reading workspace: format-specific reader + annotation/AI side panels +
 * progress persistence. Position changes are debounced to the API; reading
 * time is flushed on a 60 s heartbeat by useReadingTracker.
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

  useReadingTracker(book.id, file.id);

  const savePosition = useCallback(
    (nextPosition: BookPosition, nextPercent: number, markStatus?: 'reading' | 'completed') => {
      setPosition(nextPosition);
      setPercent(nextPercent);
      void fetch('/api/reading-progress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          bookId: book.id,
          bookFileId: file.id,
          position: nextPosition,
          progressPercent: nextPercent,
          status: markStatus ?? (initialStatus === 'completed' ? 'completed' : 'reading'),
        }),
      }).catch(() => undefined);
    },
    [book.id, file.id, initialStatus]
  );

  const markCompleted = useCallback(() => {
    setStatus('completed');
    void fetch('/api/reading-progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bookId: book.id,
        bookFileId: file.id,
        position: position ?? {},
        progressPercent: 100,
        status: 'completed',
      }),
    })
      .then(() => toast.success('Marked as completed'))
      .catch(() => toast.error('Could not update status'));
  }, [book.id, file.id, position]);

  // Fullscreen state sync
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void containerRef.current?.requestFullscreen().catch(() => toast.error('Fullscreen is not available here'));
    }
  };

  // Hide chrome on scroll-in reader? keep simple: toggle with button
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

  return (
    <div
      ref={containerRef}
      className={cn(
        '-m-4 flex flex-col md:-m-8',
        fullscreen ? 'h-dvh bg-card' : 'min-h-[calc(100dvh-7rem)]'
      )}
      data-testid="reader-container"
    >
      {/* Header */}
      {chromeVisible ? (
        <header className="flex min-h-12 flex-wrap items-center gap-1.5 border-b bg-card px-2 py-2 sm:gap-2 sm:px-3">
          <Button asChild variant="ghost" size="icon" aria-label="Back" data-testid="reader-back">
            <Link href={backHref}>
              <ArrowLeft />
            </Link>
          </Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{book.title}</p>
            <p className="truncate text-xs text-muted-foreground">{book.author ?? 'Unknown author'}</p>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              addBookmark({
                label: bookmarkForCurrent ? bookmarkForCurrent.label : `Bookmark · ${describePosition(position)}`,
                pageNumber: position && 'page' in position ? position.page : null,
                cfi: position && 'cfi' in position ? (position.cfi ?? null) : null,
                chapterTitle: position && 'chapterTitle' in position ? (position.chapterTitle as string | null) ?? null : null,
              })
            }
            data-testid="bookmark-add-button"
          >
            <BookmarkIcon className={cn('h-4 w-4', bookmarkForCurrent && 'fill-current')} />
            <span className="hidden sm:inline">Bookmark</span>
          </Button>
          <Button variant="outline" size="sm" className="px-2 text-xs sm:px-3 sm:text-sm" onClick={markCompleted} disabled={status === 'completed'}>
            {status === 'completed' ? 'Done ✓' : <><span className="sm:hidden">Complete</span><span className="hidden sm:inline">Mark completed</span></>}
          </Button>

          <div className="mx-1 h-6 w-px bg-border" aria-hidden="true" />

          <Button
            variant={panel === 'annotations' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setPanel(panel === 'annotations' ? 'none' : 'annotations')}
            data-testid="annotations-toggle"
          >
            <NotebookPen className="h-4 w-4" /> <span className="hidden sm:inline">Notes & bookmarks</span><span className="sm:hidden">Notes</span>
          </Button>
          <Button
            variant={panel === 'ai' ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setPanel(panel === 'ai' ? 'none' : 'ai')}
            disabled={!aiConfigured}
            title={aiConfigured ? 'Ask the AI about this book' : 'AI is not configured on the server'}
            data-testid="ai-toggle"
          >
            <Sparkles className="h-4 w-4" /> <span className="hidden sm:inline">Ask AI</span><span className="sm:hidden">AI</span>
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={toggleFullscreen} aria-label="Toggle fullscreen" data-testid="reader-fullscreen">
            {fullscreen ? <Minimize /> : <Maximize />}
          </Button>
          <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" onClick={toggleChrome} aria-label="Hide controls">
            <X />
          </Button>
        </header>
      ) : (
        <button
          className="absolute left-1/2 top-2 z-40 -translate-x-1/2 rounded-full border bg-card/90 px-3 py-1 text-xs shadow"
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
              initialScale={position && 'scale' in position && position.scale ? position.scale : 1.1}
              pageCountHint={file.pageCount}
              mode={mode}
              onModeChange={changeMode}
              onPositionChange={(page, totalPages, scale) => {
                savePosition({ type: 'pdf', page, scale }, totalPages > 0 ? (page / totalPages) * 100 : 0);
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
      {chromeVisible ? (
        <footer className="flex shrink-0 items-center gap-2 border-t bg-card px-2 py-1.5 text-xs text-muted-foreground sm:gap-3 sm:px-3">
          <span className="capitalize">{status.replace('_', ' ')}</span>
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-secondary">
            <div className="h-full bg-primary transition-all" style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
          </div>
          <span data-testid="reader-progress-label">{Math.round(percent)}%</span>
        </footer>
      ) : null}
    </div>
  );
}

function describePosition(position: BookPosition | null): string {
  if (!position) return 'current position';
  if ('page' in position && typeof position.page === 'number') return `p. ${position.page}`;
  if ('chapterTitle' in position && position.chapterTitle) return String(position.chapterTitle);
  return 'current position';
}
