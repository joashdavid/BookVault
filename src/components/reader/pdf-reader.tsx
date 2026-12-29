'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  GalleryVertical,
  Image as ImageIcon,
  List,
  Loader2,
  Minus,
  Plus,
  Search,
  Square,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// Worker is copied to /public by the postinstall script (self-hosted).
pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export type ReadingMode = 'single' | 'continuous';

interface SearchMatch {
  page: number;
  snippet: string;
}

interface PdfOutline {
  title?: string;
  dest?: unknown;
}

interface PdfDocProxy {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageProxy>;
  getOutline(): Promise<PdfOutline[] | null>;
  getDestination(dest: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
}

interface PdfPageProxy {
  getViewport(options: { scale: number }): { width: number; height: number };
  getTextContent(): Promise<{ items: unknown[] }>;
}

interface PdfReaderProps {
  fileUrl: string;
  initialPage: number;
  initialScale: number;
  pageCountHint: number | null;
  mode: ReadingMode;
  onModeChange: (mode: ReadingMode) => void;
  onPositionChange: (page: number, totalPages: number, scale: number) => void;
}

const PDF_OPTIONS = {
  // CJK and some embedded fonts require pdf.js resource packs.
  cMapUrl: 'https://unpkg.com/pdfjs-dist@4.4.168/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: 'https://unpkg.com/pdfjs-dist@4.4.168/standard_fonts/',
} as const;

const PAGE_GAP = 16; // px between pages in continuous mode
const DEFAULT_RATIO = 1.414; // A4-ish fallback until real ratios arrive
const CANVAS_CACHE_MAX = 8; // rendered page snapshots (JPEG data URLs + width)

type TocEntry = { title: string; page: number };
type Snapshot = { url: string; width: number };

/**
 * PDF reader with two modes:
 *  • single      — classic page-by-page navigation with a snapshot cache, so
 *                  revisiting a page is instant (no canvas re-render).
 *  • continuous  — vertical scroll with virtualization: only pages inside the
 *                  viewport (+buffer) are rendered, placeholders keep exact
 *                  page heights so the scrollbar stays honest on 200+ page
 *                  documents without loading everything into memory.
 * Switching modes preserves the current page and the saved position.
 */
export function PdfReader({
  fileUrl,
  initialPage,
  initialScale,
  pageCountHint,
  mode,
  onModeChange,
  onPositionChange,
}: PdfReaderProps) {
  const [numPages, setNumPages] = useState(pageCountHint ?? 0);
  const [pageNumber, setPageNumber] = useState(Math.max(1, initialPage || 1));
  const [scale, setScale] = useState(initialScale || 1.1);
  const [loadStage, setLoadStage] = useState<'opening' | 'rendering' | 'ready'>('opening');
  const [loadPercent, setLoadPercent] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [ratios, setRatios] = useState<Record<number, number>>({});
  const [containerWidth, setContainerWidth] = useState(0);
  const [renderWindow, setRenderWindow] = useState<{ lo: number; hi: number }>({ lo: 1, hi: 4 });
  const [toc, setToc] = useState<TocEntry[]>([]);
  const [tocOpen, setTocOpen] = useState(false);

  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<SearchMatch[]>([]);
  const [matchIndex, setMatchIndex] = useState(-1);
  const [searching, setSearching] = useState(false);

  const docRef = useRef<PdfDocProxy | null>(null);
  const pageInputRef = useRef<HTMLInputElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const canvasCacheRef = useRef<Map<string, Snapshot>>(new Map());
  const scrollRafRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const currentPageRef = useRef(Math.max(1, initialPage || 1));
  const modeTransitionRef = useRef(false);

  // Keep the latest page available to mode-transition callbacks.
  useEffect(() => {
    currentPageRef.current = pageNumber;
  }, [pageNumber]);

  const onDocumentLoadSuccess = async (pdf: PdfDocProxy) => {
    docRef.current = pdf;
    setNumPages(pdf.numPages);
    setPageNumber((current) => Math.min(current, pdf.numPages || current));
    setLoadStage('rendering');
    // Table of contents from the PDF outline (best effort).
    void (async () => {
      try {
        const outline = (await pdf.getOutline()) ?? [];
        const entries: TocEntry[] = [];
        for (const item of outline.slice(0, 80)) {
          let page = 0;
          try {
            const dest =
              typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
            if (Array.isArray(dest) && dest[0] != null) {
              page = (await pdf.getPageIndex(dest[0])) + 1;
            }
          } catch {
            page = 0;
          }
          if (page > 0) entries.push({ title: String(item.title ?? 'Section').slice(0, 120), page });
        }
        setToc(entries);
      } catch {
        setToc([]);
      }
    })();

    // Page dimensions are measured lazily when react-pdf loads a page.
    // Avoid walking the entire document before the user has viewed those pages.
  };

  // ── Position persistence (debounced upstream in ReaderShell) ───────────────
  useEffect(() => {
    if (!numPages) return;
    const timer = setTimeout(() => onPositionChange(pageNumber, numPages, scale), 700);
    return () => clearTimeout(timer);
  }, [pageNumber, numPages, scale, onPositionChange]);

  // ── AI citations (and panel jumps) can navigate pages ──────────────────────
  const goToPage = useCallback(
    (page: number, smooth = true) => {
      const clamped = Math.min(Math.max(1, Math.round(page)), numPages || page);
      currentPageRef.current = clamped;
      setPageNumber(clamped);
      if (mode === 'continuous' && viewerRef.current) {
        const top = continuousTop(clamped) - 8;
        viewerRef.current.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mode, numPages, ratios, containerWidth, scale]
  );

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      if (typeof detail === 'number' && detail >= 1) goToPage(detail);
    };
    window.addEventListener('bookvault:goto-page', handler);
    return () => window.removeEventListener('bookvault:goto-page', handler);
  }, [goToPage]);

  // ── Continuous mode: measure the viewport ──────────────────────────────────
  useEffect(() => {
    const element = viewerRef.current;
    if (!element) return;
    const update = () => setContainerWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // On narrow screens, keep continuous pages fitted to the available reading
  // width. Desktop retains the normal zoom behavior. The viewer itself has
  // 16px padding on each side, so reserve 32px for that padding.
  const isMobileViewport = containerWidth > 0 && containerWidth < 640;
  const availablePageWidth = Math.max(200, containerWidth - 32);
  const pageWidth = isMobileViewport
    ? Math.min(availablePageWidth, Math.round(availablePageWidth * 0.96 * scale))
    : Math.max(200, Math.round(containerWidth * 0.9 * scale));
  const heightOf = useCallback(
    (page: number) => Math.round(pageWidth * (ratios[page] ?? DEFAULT_RATIO)),
    [pageWidth, ratios]
  );

  // Cumulative page offsets (in scroll-content coordinates).
  const offsets = useMemo(() => {
    const tops: number[] = [0];
    for (let page = 1; page < Math.max(numPages, 1); page += 1) {
      tops.push(tops[page - 1] + heightOf(page) + PAGE_GAP);
    }
    return tops; // offsets[page-1] = top of `page`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numPages, heightOf]);

  const continuousTop = useCallback(
    (page: number) => offsets[Math.min(Math.max(page - 1, 0), offsets.length - 1)] ?? 0,
    [offsets]
  );

  // Measure only pages that react-pdf actually loads (visible/near-visible).
  // Unloaded pages retain the fallback ratio until the user scrolls near them.
  const updatePageRatio = useCallback((page: number, pdfPage: PdfPageProxy) => {
    const viewport = pdfPage.getViewport({ scale: 1 });
    if (!viewport.width || !viewport.height) return;
    const ratio = viewport.height / viewport.width;
    if (!Number.isFinite(ratio) || ratio <= 0) return;

    setRatios((current) => {
      if (current[page] != null && Math.abs(current[page] - ratio) < 0.001) {
        return current;
      }
      return { ...current, [page]: ratio };
    });
  }, []);

  // When entering continuous mode, restore the page that was visible
  // before the layout changed. Capture pageNumber from this render: the
  // scroll listener must not be allowed to replace it with an intermediate
  // page calculated from the old scroll position.
  useEffect(() => {
    if (mode !== 'continuous' || !viewerRef.current || numPages <= 0) {
      return;
    }

    const pageToRestore = Math.min(Math.max(1, pageNumber), numPages);
    modeTransitionRef.current = true;

    const timer = window.setTimeout(() => {
      currentPageRef.current = pageToRestore;
      setPageNumber(pageToRestore);
      goToPage(pageToRestore, false);

      // Keep the guard active through the next paint so the scroll event
      // caused by scrollTo cannot publish an intermediate page number.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          modeTransitionRef.current = false;
        });
      });
    }, 100);

    return () => {
      window.clearTimeout(timer);
      modeTransitionRef.current = false;
    };

    // Intentionally capture pageNumber only when the mode changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, numPages]);

  // ── Virtualization: track the scroll position (rAF-throttled) ──────────────
  useEffect(() => {
    if (mode !== 'continuous') return;
    const element = viewerRef.current;
    if (!element) return;

    const onScroll = () => {
      if (scrollRafRef.current != null) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;

        // Ignore intermediate scroll positions while restoring the page
        // after switching from single-page to continuous mode.
        if (modeTransitionRef.current) {
          return;
        }

        const scrollTop = element.scrollTop;
        const viewportBottom = scrollTop + element.clientHeight;

// Keep fewer live canvases around the viewport on mobile devices.
// const buffer = element.clientHeight * (isMobileViewport ? 0.75 : 1.0);
const buffer = element.clientHeight * (isMobileViewport ? 0.35 : 0.75);

const windowTop = scrollTop - buffer;
const windowBottom = viewportBottom + buffer;

        // Binary search for the page at the middle of the viewport.
        const middle = scrollTop + element.clientHeight / 2;
        let lo = 0;
        let hi = offsets.length - 1;
        let current = 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (offsets[mid] <= middle) {
            current = mid + 1;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        currentPageRef.current = current;
        setPageNumber(current);

        // Pages that intersect the render window (current ± a bit).
        let first = current;
        while (first > 1 && offsets[first - 2] > windowTop) first -= 1;
        let last = current;
        while (last < numPages && offsets[last] < windowBottom) last += 1;
        setRenderWindow((previous) =>
          previous.lo === first && previous.hi === last ? previous : { lo: first, hi: last }
        );
      });
    };

    onScroll();
    element.addEventListener('scroll', onScroll, { passive: true });
    // return () => {
    //   element.removeEventListener('scroll', onScroll);
    //   if (scrollRafRef.current != null) cancelAnimationFrame(scrollRafRef.current);
    // };
    return () => {
  element.removeEventListener('scroll', onScroll);

  if (scrollRafRef.current != null) {
    cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = null; // Critical: allow the next listener to schedule updates
  }
};
  }, [mode, offsets, numPages, isMobileViewport]);

  // ── Zoom — in continuous mode only the in-window pages re-render, which is
  // cheap; no debounce needed to stay responsive.
  const applyZoom = useCallback(
    (delta: number) => {
      setScale((current) => Math.min(3, Math.max(0.6, +(current + delta).toFixed(2))));
    },
    []
  );

  // ── Single-page snapshot cache ──────────────────────────────────────────────
  const cacheKey = (page: number) => `${page}@${scale.toFixed(2)}`;

  /** Stores a JPEG snapshot of the rendered page so revisits skip re-rendering. */
  const snapshotCurrentPage = useCallback(() => {
    const canvas = viewerRef.current?.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas || canvas.clientWidth === 0) return;
    try {
      const cache = canvasCacheRef.current;
      cache.set(cacheKey(pageNumber), {
        url: canvas.toDataURL('image/jpeg', 0.82),
        width: canvas.clientWidth,
      });
      // LRU: drop the oldest entries beyond the cap.
      while (cache.size > CANVAS_CACHE_MAX) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
      }
    } catch {
      // Snapshot is best-effort only.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber, scale]);

  const cachedSnapshot = canvasCacheRef.current.get(cacheKey(pageNumber));
  const runSearch = useCallback(async () => {
    const doc = docRef.current;
    const term = query.trim().toLowerCase();
    if (!doc || !term) return;
    setSearching(true);
    try {
      const results: SearchMatch[] = [];
      const limit = Math.min(doc.numPages, 500);
      for (let page = 1; page <= limit; page += 1) {
        const pdfPage = await doc.getPage(page);
        const content = await pdfPage.getTextContent();
        const text = content.items
          .map((item) =>
            item && typeof item === 'object' && 'str' in item
              ? String((item as { str?: string }).str ?? '')
              : ''
          )
          .join(' ')
          .replace(/\s+/g, ' ')
          .toLowerCase();
        let index = text.indexOf(term);
        let foundOnPage = 0;
        while (index !== -1 && foundOnPage < 3 && results.length < 120) {
          results.push({
            page,
            snippet: `…${text.slice(Math.max(0, index - 40), index + term.length + 40)}…`,
          });
          foundOnPage += 1;
          index = text.indexOf(term, index + term.length);
        }
        if (results.length >= 120) break;
      }
      setMatches(results);
      setMatchIndex(results.length > 0 ? 0 : -1);
      if (results.length > 0) goToPage(results[0].page);
    } finally {
      setSearching(false);
    }
  }, [query, goToPage]);

  const stepMatch = useCallback(
    (delta: number) => {
      if (matches.length === 0) return;
      const next = (matchIndex + delta + matches.length) % matches.length;
      setMatchIndex(next);
      goToPage(matches[next].page);
    },
    [matches, matchIndex, goToPage]
  );

  // ── Single-page touch swipe navigation ─────────────────────────────────────
  const handleSinglePageTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (mode !== 'single' || event.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }

    const target = event.target as HTMLElement;
    if (target.closest('button, input, textarea, select, a')) {
      swipeStartRef.current = null;
      return;
    }

    const touch = event.touches[0];
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleSinglePageTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;

    if (mode !== 'single' || !start || event.changedTouches.length !== 1) return;

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;

    // Require a deliberate horizontal gesture; ignore taps and vertical scrolls.
    const minSwipeDistance = 55;
    if (
      Math.abs(deltaX) < minSwipeDistance ||
      Math.abs(deltaX) < Math.abs(deltaY) * 1.25
    ) {
      return;
    }

    if (deltaX < 0) {
      goToPage(pageNumber + 1);
    } else {
      goToPage(pageNumber - 1);
    }
  };

  const renderPageSlot = (page: number, allowSnapshot: boolean) => {
    const key = cacheKey(page);
    const snapshot = canvasCacheRef.current.get(key);
    if (snapshot) {
      return (
        <img
          src={snapshot.url}
          alt={`Page ${page}`}
          width={snapshot.width}
          draggable={false}
          className="mx-auto block h-auto max-w-full rounded shadow-md"
        />
      );
    }
    return (
      <Page
  pageNumber={page}
  className="mx-auto max-w-full"
  width={pageWidth}
  devicePixelRatio={isMobileViewport ? 1 : Math.min(window.devicePixelRatio || 1, 2)}
  onLoadSuccess={(pdfPage) => updatePageRatio(page, pdfPage as PdfPageProxy)}
  renderTextLayer
  renderAnnotationLayer
  onRenderSuccess={() => {
    setLoadStage('ready');
    if (allowSnapshot) snapshotCurrentPage();
  }}
  loading={
    <div
      style={{ height: Math.round(pageWidth * (ratios[page] ?? DEFAULT_RATIO)) }}
      className="flex items-center justify-center rounded bg-card shadow-md"
    >
      <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
    </div>
  }
/>
    );
  };

  const modeButton = (value: ReadingMode, label: string, icon: React.ReactNode, testid: string) => (
    <button
      onClick={() => onModeChange(value)}
      aria-pressed={mode === value}
      className={cn(
        'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] transition-colors sm:text-xs',
        mode === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-secondary'
      )}
      data-testid={testid}
    >
      {icon}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" data-testid="pdf-reader">
      {/* toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-card px-1.5 py-1.5 sm:gap-1.5 sm:px-2">
        {modeButton('single', 'Single page', <Square className="h-3.5 w-3.5" />, 'reader-mode-single')}
        {modeButton('continuous', 'Continuous scroll', <GalleryVertical className="h-3.5 w-3.5" />, 'reader-mode-continuous')}

        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />

        {mode === 'single' ? (
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Previous page"
              onClick={() => goToPage(pageNumber - 1)}
              disabled={pageNumber <= 1}
            >
              <ChevronLeft />
            </Button>
            <div className="flex items-center gap-1 text-sm">
              <input
                ref={pageInputRef}
                aria-label="Page number"
                className="h-7 w-12 rounded-md border bg-card px-2 text-center text-sm outline-none focus:ring-2 focus:ring-ring"
                value={pageNumber}
                data-testid="reader-page-input"
                onChange={(event) => {
                  const value = Number(event.target.value.replace(/\D/g, ''));
                  if (Number.isFinite(value) && value >= 1) goToPage(value);
                }}
              />
              <span className="text-muted-foreground">/ {numPages || '…'}</span>
            </div>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Next page"
              onClick={() => goToPage(pageNumber + 1)}
              disabled={numPages > 0 && pageNumber >= numPages}
            >
              <ChevronRight />
            </Button>
          </>
        ) : (
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <span data-testid="reader-scroll-page">p. {pageNumber}</span>
            <span>/ {numPages || '…'}</span>
          </div>
        )}

        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />

        <Button variant="ghost" size="icon-sm" aria-label="Zoom out" onClick={() => applyZoom(-0.15)}>
          <Minus />
        </Button>
        <span className="w-12 text-center text-xs text-muted-foreground">{Math.round(scale * 100)}%</span>
        <Button variant="ghost" size="icon-sm" aria-label="Zoom in" onClick={() => applyZoom(0.15)}>
          <Plus />
        </Button>

        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />

        {toc.length > 0 ? (
          <Button
            variant={tocOpen ? 'secondary' : 'ghost'}
            size="sm"
            onClick={() => setTocOpen((open) => !open)}
            data-testid="pdf-toc-button"
          >
            <List /> <span className="hidden sm:inline">Contents</span>
          </Button>
        ) : null}

        <Button
          variant={searchOpen ? 'secondary' : 'ghost'}
          size="sm"
          onClick={() => setSearchOpen((open) => !open)}
          data-testid="pdf-search-toggle"
        >
          <Search /> <span className="hidden sm:inline">Search in document</span>
        </Button>
      </div>

      {/* table of contents */}
      {tocOpen && toc.length > 0 ? (
        <div className="max-h-48 overflow-y-auto border-b bg-secondary/50 p-2 thin-scroll" data-testid="pdf-toc-panel">
          <ul className="space-y-0.5">
            {toc.map((entry, index) => (
              <li key={`${entry.page}-${index}`}>
                <button
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-secondary"
                  onClick={() => {
                    goToPage(entry.page);
                    setTocOpen(false);
                  }}
                >
                  <ArrowDownToLine className="h-3 w-3 shrink-0 text-muted-foreground" />
                  <span className="line-clamp-1">{entry.title}</span>
                  <span className="ml-auto shrink-0 text-muted-foreground">p. {entry.page}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* search panel */}
      {searchOpen ? (
        <div className="border-b bg-secondary/50 p-2" data-testid="pdf-search-panel">
          <div className="flex items-center gap-2">
            <Input
              autoFocus
              placeholder="Find in document…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void runSearch();
              }}
              className="h-8"
              data-testid="pdf-search-input"
            />
            <Button size="sm" variant="outline" onClick={() => void runSearch()} disabled={searching || !query.trim()}>
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <CornerDownLeft className="h-4 w-4" />} Find
            </Button>
            {matches.length > 0 ? (
              <>
                <Button size="icon-sm" variant="ghost" aria-label="Previous match" onClick={() => stepMatch(-1)}>
                  <ChevronLeft />
                </Button>
                <span className="text-xs text-muted-foreground">
                  {matchIndex + 1} / {matches.length}
                </span>
                <Button size="icon-sm" variant="ghost" aria-label="Next match" onClick={() => stepMatch(1)}>
                  <ChevronRight />
                </Button>
              </>
            ) : null}
          </div>
          {matches.length > 0 ? (
            <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto thin-scroll">
              {matches.map((match, index) => (
                <li key={`${match.page}-${index}`}>
                  <button
                    className="flex w-full items-start gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-secondary"
                    onClick={() => {
                      goToPage(match.page);
                      setMatchIndex(index);
                    }}
                  >
                    <span className="font-semibold text-primary">p. {match.page}</span>
                    <span className="line-clamp-1 text-muted-foreground">{match.snippet}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : query && !searching ? (
            <p className="mt-2 text-xs text-muted-foreground">No matches found.</p>
          ) : null}
        </div>
      ) : null}

      {/* document */}
      <div
        ref={viewerRef}
        className="min-h-0 min-w-0 flex-1 overflow-auto bg-neutral-200 p-2 thin-scroll dark:bg-neutral-950 sm:p-4"
        data-testid="pdf-viewer"
      >
        {loadError ? (
          <div className="flex h-64 items-center justify-center text-sm text-destructive">{loadError}</div>
        ) : (
          <Document
            file={fileUrl}
            options={PDF_OPTIONS}
            onLoadSuccess={onDocumentLoadSuccess}
            onLoadError={() =>
              setLoadError('The PDF could not be loaded. It may be corrupted or the link expired — reload the page.')
            }
            onLoadProgress={({ loaded, total }) => {
              if (total > 0) setLoadPercent(Math.min(100, Math.round((loaded / total) * 100)));
            }}
            className={mode === 'continuous' ? '' : 'mx-auto w-fit'}
          >
            {mode === 'single' ? (
              <div
                className="mx-auto w-fit"
                onTouchStart={handleSinglePageTouchStart}
                onTouchEnd={handleSinglePageTouchEnd}
                onTouchCancel={() => {
                  swipeStartRef.current = null;
                }}
                style={{ touchAction: 'pan-y' }}
                data-testid="pdf-single-page-swipe"
              >
                {cachedSnapshot ? (
                  <img
                    src={cachedSnapshot.url}
                    alt={`Page ${pageNumber}`}
                    width={cachedSnapshot.width}
                    draggable={false}
                    className="block h-auto max-w-full rounded shadow-md"
                  />
                ) : (
                  <Page
                    key={cacheKey(pageNumber)}
                    className="mx-auto max-w-full"
                    pageNumber={pageNumber}
                    width={isMobileViewport ? availablePageWidth : undefined}
                    scale={isMobileViewport ? undefined : scale}
                    onLoadSuccess={(pdfPage) => updatePageRatio(pageNumber, pdfPage as PdfPageProxy)}
                    renderTextLayer
                    renderAnnotationLayer
                    onRenderSuccess={() => {
                      setLoadStage('ready');
                      snapshotCurrentPage();
                    }}
                    loading={
                      <div className="flex h-[80vh] w-[60vw] items-center justify-center rounded bg-card">
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                      </div>
                    }
                  />
                )}
              </div>
            ) : (
              <div className="mx-auto flex max-w-full flex-col items-center" style={{ width: pageWidth }}>
                {Array.from({ length: Math.max(numPages, 1) }, (_, index) => index + 1).map((page) => {
                  const visible = page >= renderWindow.lo && page <= renderWindow.hi;
                  return (
                    <div
                      key={page}
                      data-page={page}
                      style={{
                        height: visible ? undefined : heightOf(page),
                        marginBottom: PAGE_GAP,
                      }}
                      className="w-full"
                    >
                      {visible ? (
                        renderPageSlot(page, false)
                      ) : (
                        <div
                          style={{ height: heightOf(page) }}
                          className="flex items-center justify-center rounded border border-border/40 bg-card/60 shadow-sm"
                        >
                          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                            <ImageIcon className="h-3.5 w-3.5" /> Page {page}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Document>
        )}
      </div>

      {/* staged loading indicator: Opening document → Rendering page → ready */}
      {loadStage !== 'ready' && !loadError ? (
        <div
          className="pointer-events-none absolute bottom-3 right-3 z-10 flex items-center gap-2 rounded-full border bg-card/95 px-3 py-1.5 text-xs text-muted-foreground shadow"
          data-testid="pdf-load-stage"
        >
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          {loadStage === 'opening'
            ? `Opening document… ${loadPercent > 0 ? `${loadPercent}%` : ''}`
            : `Rendering page ${pageNumber} of ${numPages || '…'}…`}
        </div>
      ) : null}
    </div>
  );
}
