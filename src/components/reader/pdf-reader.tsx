'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';
import {
  ArrowDownToLine,
  ChevronLeft,
  ChevronRight,
  CornerDownLeft,
  EllipsisVertical,
  GalleryVertical,
  MoveHorizontal,
  Maximize,
  Ruler,
  List,
  Loader2,
  Minus,
  Plus,
  Search,
  Square,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

// Worker + cMaps + standard fonts are copied to /public by the postinstall
// script (self-hosted: works offline, no third-party CDN latency).
pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

export type ReadingMode = 'single' | 'continuous';
export type FitMode = 'width' | 'page' | 'actual' | 'custom';

interface SearchMatch {
  page: number;
  snippet: string;
}

interface PdfOutline {
  title?: string;
  dest?: unknown;
}

interface PdfViewport {
  width: number;
  height: number;
}

interface PdfPageProxy {
  pageNumber: number;
  getViewport(options: { scale: number }): PdfViewport;
  getTextContent(): Promise<{ items: unknown[] }>;
  render(options: {
    canvasContext: CanvasRenderingContext2D;
    viewport: PdfViewport;
  }): { promise: Promise<void>; cancel(): void };
}

interface PdfDocProxy {
  numPages: number;
  getPage(pageNumber: number): Promise<PdfPageProxy>;
  getOutline(): Promise<PdfOutline[] | null>;
  getDestination(dest: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
}

interface PdfReaderProps {
  fileUrl: string;
  initialPage: number;
  /** Effective zoom multiplier where 1 = fit width. */
  initialScale: number;
  initialFitMode?: FitMode;
  pageCountHint: number | null;
  mode: ReadingMode;
  onModeChange: (mode: ReadingMode) => void;
  /** Called on every position change; the parent debounces persistence. */
  onPositionChange: (
    page: number,
    totalPages: number,
    scale: number,
    fractionInPage?: number,
    fitMode?: FitMode
  ) => void;
}

const PDF_OPTIONS = {
  // CJK and some embedded fonts require pdf.js resource packs (self-hosted).
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: '/pdfjs/standard_fonts/',
} as const;

const PAGE_GAP = 16; // px between pages in continuous mode
const DEFAULT_RATIO = 1.414; // A4-ish fallback until a page is measured
const CANVAS_CACHE_MAX = 8; // rendered page snapshots (JPEG data URLs + width)
const MEASURE_BATCH = 40; // pages measured per micro-batch after document load
const MAX_RENDER_WINDOW = 14; // never mount more than this many pages at once

type TocEntry = { title: string; page: number };
type Snapshot = { url: string; width: number };
type PageDims = Record<number, { w: number; h: number }>;

const clampPage = (page: number, numPages: number) =>
  Math.min(Math.max(1, Math.round(page)), Math.max(1, numPages));

interface PageSlotProps {
  page: number;
  visible: boolean;
  placeholderHeight: number;
  pageWidth: number;
  pixelRatio: number;
  snapshot: Snapshot | null;
  onRendered: () => void;
}

/** One page row in continuous mode. Memoized so scroll-driven re-renders of
 *  the 200+ row list stay cheap — only slots whose props actually changed
 *  re-render. */
const PageSlot = memo(function PageSlot({
  page,
  visible,
  placeholderHeight,
  pageWidth,
  pixelRatio: slotPixelRatio,
  snapshot,
  onRendered,
}: PageSlotProps) {
  if (!visible) {
    return (
      <div
        style={{ height: placeholderHeight }}
        className="flex items-center justify-center rounded border border-border/40 bg-card/60 shadow-sm"
      >
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Square className="h-3 w-3" /> Page {page}
        </span>
      </div>
    );
  }
  if (snapshot && Math.abs(snapshot.width - pageWidth) < 2) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={snapshot.url}
        alt={`Page ${page}`}
        width={snapshot.width}
        draggable={false}
        className="mx-auto block h-auto rounded shadow-md"
      />
    );
  }
  return (
    <Page
      pageNumber={page}
      className="mx-auto"
      width={pageWidth}
      devicePixelRatio={slotPixelRatio}
      renderTextLayer
      renderAnnotationLayer
      onRenderSuccess={onRendered}
      onRenderError={(error: unknown) => console.error('[pdf-debug] render error page', page, error)}
      onGetTextError={(error: unknown) => console.error('[pdf-debug] text error page', page, error)}
      loading={
        <div
          style={{ height: placeholderHeight }}
          className="flex items-center justify-center rounded bg-card shadow-md"
        >
          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        </div>
      }
    />
  );
});

/**
 * PDF reader with two modes:
 *  • single      — classic page-by-page navigation with a snapshot cache and
 *                  an idle-time prefetch of the next page, so page turns feel
 *                  instant without blocking the main thread.
 *  • continuous  — vertical scroll with virtualization: only pages inside the
 *                  viewport (+buffer) are mounted; placeholders keep exact
 *                  measured page heights so the scrollbar stays honest on
 *                  200+ page documents.
 *
 * Reliability model (fixes for page-5/6 rendering stop, wrong page restore
 * and scroll drift):
 *  1. Every page's dimensions are measured upfront (batched pdf.js getPage —
 *     no rendering), so cumulative offsets are exact from the start.
 *  2. Restore/scroll-to-page uses those exact offsets.
 *  3. A fraction-based anchor re-pins the viewport whenever page heights
 *     change (zoom, fit-page, late measurement) — content never shifts.
 */
export function PdfReader({
  fileUrl,
  initialPage,
  initialScale,
  initialFitMode,
  pageCountHint,
  mode,
  onModeChange,
  onPositionChange,
}: PdfReaderProps) {
  const targetPage = Math.max(1, Math.round(initialPage || 1));

  const [numPages, setNumPages] = useState(pageCountHint ?? 0);
  const [pageNumber, setPageNumber] = useState(clampPage(targetPage, pageCountHint ?? targetPage));
  const [fitMode, setFitMode] = useState<FitMode>(initialFitMode ?? 'width');
  const [zoom, setZoom] = useState(initialScale > 0 ? initialScale : 1);
  const [loadStage, setLoadStage] = useState<'opening' | 'rendering' | 'ready'>('opening');
  const [loadPercent, setLoadPercent] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [dims, setDims] = useState<PageDims>({});
  const [measureDone, setMeasureDone] = useState(false);
  const [container, setContainer] = useState({ width: 0, height: 0 });
  const [pixelRatio, setPixelRatio] = useState(1);
  const [renderWindow, setRenderWindow] = useState<{ lo: number; hi: number }>({
    lo: Math.max(1, targetPage - 1),
    hi: targetPage + 3,
  });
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
  const pinchRef = useRef<{ startDist: number; startRatio: number } | null>(null);
  const currentPageRef = useRef<number>(pageNumber);
  const fractionRef = useRef(0); // 0..1 position inside the current page
  const anchorRef = useRef<{ page: number; fraction: number } | null>(null);
  const restoredRef = useRef(false);
  const modeTransitionRef = useRef(false);
  const suppressAnchorUntilRef = useRef(0);
  const measureTokenRef = useRef(0);
  const initialPageRef = useRef(targetPage);
  const prevModeRef = useRef<ReadingMode>(mode);
  const [, forceTick] = useState(0); // bumps when snapshots are added to the cache

  // ── Reset everything when a different file is opened ───────────────────────
  useEffect(() => {
    setNumPages(pageCountHint ?? 0);
    setPageNumber(clampPage(targetPage, pageCountHint ?? targetPage));
    setDims({});
    setMeasureDone(false);
    setLoadStage('opening');
    setLoadPercent(0);
    setLoadError(null);
    setToc([]);
    setMatches([]);
    setMatchIndex(-1);
    restoredRef.current = false;
    initialPageRef.current = targetPage;
    currentPageRef.current = clampPage(targetPage, pageCountHint ?? targetPage);
    fractionRef.current = 0;
    anchorRef.current = null;
    canvasCacheRef.current.clear();
    forceTick((t) => t + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileUrl]);

  // Device pixel ratio (read in an effect to stay SSR-safe).
  useEffect(() => {
    setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  }, []);

  useEffect(() => {
    currentPageRef.current = pageNumber;
  }, [pageNumber]);

  // ── Document opened: load outline + measure every page upfront ─────────────
  const onDocumentLoadSuccess = async (pdf: PdfDocProxy) => {
    docRef.current = pdf;
    setNumPages(pdf.numPages);
    setLoadStage('rendering');

    // 1. Table of contents from the PDF outline (best effort).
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

    // 2. Measure all page viewports in small batches. getPage() is cheap
    //    (no rendering) and gives exact ratios, which makes every offset,
    //    scroll jump and page-restore computation exact for the whole
    //    document — the root fix for drift on mixed-size PDFs.
    const token = ++measureTokenRef.current;
    const collected: PageDims = {};
    for (let start = 1; start <= pdf.numPages; start += MEASURE_BATCH) {
      const end = Math.min(pdf.numPages, start + MEASURE_BATCH - 1);
      try {
        const pages = await Promise.all(
          Array.from({ length: end - start + 1 }, (_, k) => pdf.getPage(start + k))
        );
        for (const pdfPage of pages) {
          const viewport = pdfPage.getViewport({ scale: 1 });
          if (viewport.width > 0 && viewport.height > 0) {
            collected[pdfPage.pageNumber] = { w: viewport.width, h: viewport.height };
          }
        }
        if (token !== measureTokenRef.current) return;
        setDims({ ...collected });
        // Yield to the browser between batches so renders/scrolls stay smooth.
        await new Promise((resolve) => setTimeout(resolve, 0));
      } catch {
        // Measurement is progressive; failures fall back to the default ratio.
      }
    }
    if (token !== measureTokenRef.current) return;
    setMeasureDone(true);
  };

  const onDocumentLoadError = () => {
    setLoadError(
      'The PDF could not be loaded. It may be corrupted or the link expired — reload the page.'
    );
    setLoadStage('ready');
  };

  // ── Geometry ────────────────────────────────────────────────────────────────
  // Track the viewer's box; the reader column is the width source of truth.
  useEffect(() => {
    const element = viewerRef.current;
    if (!element) return;
    const update = () => {
      setContainer((previous) => {
        if (previous.width === element.clientWidth && previous.height === element.clientHeight) {
          return previous;
        }
        return { width: element.clientWidth, height: element.clientHeight };
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const isMobileViewport = container.width > 0 && container.width < 640;
  const padX = isMobileViewport ? 8 : 16; // matches the viewer's p-2 / sm:p-4
  const padY = padX;
  const baseWidth = Math.max(160, container.width - padX * 2);
  const availableHeight = Math.max(200, container.height - padY * 2);

  const ratioOf = useCallback(
    (page: number) => {
      const dim = dims[page];
      if (!dim) return DEFAULT_RATIO;
      const ratio = dim.h / dim.w;
      return Number.isFinite(ratio) && ratio > 0 ? ratio : DEFAULT_RATIO;
    },
    [dims]
  );

  const naturalWidthOf = useCallback(
    (page: number) => {
      const dim = dims[page];
      return dim ? dim.w * (96 / 72) : baseWidth; // PDF pt → CSS px
    },
    [dims, baseWidth]
  );

  // The unified zoom model: 1.0 = fit width. `fitMode` picks the basis and
  // `zoom` scales it for custom zoom. Works identically on mobile & desktop.
  const pageWidth = useMemo(() => {
    if (fitMode === 'width') return baseWidth;
    if (fitMode === 'page') {
      return Math.max(120, Math.min(baseWidth, availableHeight / Math.max(ratioOf(pageNumber), 0.2)));
    }
    if (fitMode === 'actual') {
      return Math.max(120, Math.min(naturalWidthOf(pageNumber), baseWidth * 5));
    }
    return Math.max(60, Math.min(baseWidth * zoom, baseWidth * 5));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitMode, baseWidth, availableHeight, pageNumber, zoom, ratioOf, naturalWidthOf]);

  const effectiveScale = baseWidth > 0 ? pageWidth / baseWidth : 1;

  // The rendered page is wider than the viewport when zoomed beyond fit width
  // (custom zoom, actual size on large pages). Touch devices must then be able
  // to pan horizontally — with a static `touch-pan-y` the right side of the
  // page was unreachable, which read as "continuous scroll not responsive" on
  // mobile. Fit-width / fit-page (≤ viewport) stays vertical-only so the
  // single-mode swipe page-turn keeps working.
  const canPanX = baseWidth > 0 && pageWidth > baseWidth + 1;

  const heightOf = useCallback(
    (page: number) => Math.round(pageWidth * ratioOf(page)),
    [pageWidth, ratioOf]
  );

  // Cumulative page offsets (offsets[page-1] = top of `page`).
  const offsets = useMemo(() => {
    const tops: number[] = [0];
    for (let page = 1; page < Math.max(numPages, 1); page += 1) {
      tops.push(tops[page - 1] + heightOf(page) + PAGE_GAP);
    }
    return tops;
  }, [numPages, heightOf]);

  const offsetsRef = useRef(offsets);
  useEffect(() => {
    offsetsRef.current = offsets;
  }, [offsets]);

  const continuousTop = useCallback(
    (page: number) => offsets[Math.min(Math.max(page - 1, 0), offsets.length - 1)] ?? 0,
    [offsets]
  );

  // ── Snapshot cache (single-page mode revisits + prefetch) ──────────────────
  const cacheKey = (page: number, width: number) => `${page}@${Math.round(width)}`;

  const pushSnapshot = useCallback((key: string, snapshot: Snapshot) => {
    const cache = canvasCacheRef.current;
    cache.delete(key);
    cache.set(key, snapshot);
    while (cache.size > CANVAS_CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    forceTick((t) => t + 1);
  }, []);

  /** Renders `page` off-screen with pdf.js and stores a JPEG snapshot. */
  const renderSnapshot = useCallback(
    async (page: number) => {
      const doc = docRef.current;
      if (!doc || page < 1 || page > doc.numPages || pageWidth <= 0) return;
      const key = cacheKey(page, pageWidth);
      if (canvasCacheRef.current.has(key)) return;
      let canvas: HTMLCanvasElement | null = null;
      try {
        const pdfPage = await doc.getPage(page);
        const unit = pdfPage.getViewport({ scale: 1 });
        const dpr = pixelRatio;
        const scale = (pageWidth / unit.width) * dpr;
        const viewport = pdfPage.getViewport({ scale });
        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const context = canvas.getContext('2d');
        if (!context) return;
        await pdfPage.render({ canvasContext: context, viewport }).promise;
        pushSnapshot(key, { url: canvas.toDataURL('image/jpeg', 0.82), width: Math.round(pageWidth) });
      } catch {
        // Prefetch / snapshot is best-effort only.
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    },
    [pageWidth, pixelRatio, pushSnapshot]
  );

  const snapshotCurrentPage = useCallback(() => {
    const canvas = viewerRef.current?.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas || canvas.clientWidth === 0) return;
    try {
      pushSnapshot(cacheKey(pageNumber, pageWidth), {
        url: canvas.toDataURL('image/jpeg', 0.82),
        width: canvas.clientWidth,
      });
    } catch {
      // Snapshot is best-effort only.
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber, pageWidth, pushSnapshot]);

  // Idle-time prefetch of the next page in single mode → page turns are instant.
  useEffect(() => {
    if (mode !== 'single' || loadStage !== 'ready' || !numPages) return;
    const timer = window.setTimeout(() => {
      void renderSnapshot(pageNumber + 1);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [mode, loadStage, pageNumber, numPages, renderSnapshot]);

  // ── Position reporting (parent debounces the network save) ─────────────────
  useEffect(() => {
    if (!numPages) return;
    onPositionChange(pageNumber, numPages, effectiveScale, fractionRef.current, fitMode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageNumber, numPages, effectiveScale, fitMode]);

  // ── Navigation ─────────────────────────────────────────────────────────────
  const goToPage = useCallback(
    // Instant (auto) jump — like desktop PDF readers. Native wheel/touch
    // scrolling stays smooth; animating programmatic jumps races against the
    // scroll anchor on long distances and mid-measurement layouts.
    (page: number, _smooth = false) => {
      const clamped = clampPage(page, numPages || page);
      currentPageRef.current = clamped;
      fractionRef.current = 0;
      anchorRef.current = { page: clamped, fraction: 0 };
      suppressAnchorUntilRef.current = performance.now() + 600;
      setPageNumber(clamped);
      if (mode === 'continuous' && viewerRef.current) {
        const top = offsetsRef.current[clamped - 1] ?? 0;
        suppressAnchorUntilRef.current = performance.now() + 600;
        viewerRef.current.scrollTo({ top, behavior: 'auto' });
      }
    },
    [mode, numPages]
  );

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<number>).detail;
      if (typeof detail === 'number' && detail >= 1) goToPage(detail);
    };
    window.addEventListener('bookvault:goto-page', handler);
    return () => window.removeEventListener('bookvault:goto-page', handler);
  }, [goToPage]);

  // ── Continuous mode: initial restore + mode transitions ────────────────────
  // Initial restore: wait until the target page has been measured (or
  // measurement finished) so we scroll to the EXACT offset once.
  useEffect(() => {
    if (mode !== 'continuous' || numPages <= 0 || restoredRef.current) return;
    const target = clampPage(initialPageRef.current, numPages);
    if (viewerRef.current == null) return;
    if (dims[target] == null && !measureDone) return;

    restoredRef.current = true;
    modeTransitionRef.current = true;
    currentPageRef.current = target;
    fractionRef.current = 0;
    anchorRef.current = { page: target, fraction: 0 };
    suppressAnchorUntilRef.current = performance.now() + 500;
    setPageNumber(target);
    setRenderWindow({ lo: Math.max(1, target - 1), hi: Math.min(target + 3, numPages) });

    requestAnimationFrame(() => {
      const element = viewerRef.current;
      if (!element) {
        modeTransitionRef.current = false;
        return;
      }
      element.scrollTop = offsetsRef.current[target - 1] ?? 0;
      // Keep the guard through the next paints so the scroll event caused by
      // the programmatic scroll cannot publish an intermediate page number.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          modeTransitionRef.current = false;
        });
      });
    });
  }, [mode, numPages, dims, measureDone]);

  // Mode switch (single → continuous): restore the exact visible position.
  useEffect(() => {
    const wasMode = prevModeRef.current;
    prevModeRef.current = mode;
    if (mode !== 'continuous' || wasMode === 'continuous' || !restoredRef.current || numPages <= 0) {
      return;
    }
    const target = clampPage(currentPageRef.current, numPages);
    const fraction = Math.min(1, Math.max(0, fractionRef.current));
    anchorRef.current = { page: target, fraction };
    modeTransitionRef.current = true;
    suppressAnchorUntilRef.current = performance.now() + 500;

    requestAnimationFrame(() => {
      const element = viewerRef.current;
      if (!element) {
        modeTransitionRef.current = false;
        return;
      }
      element.scrollTop =
        (offsetsRef.current[target - 1] ?? 0) + fraction * heightOf(target);
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          modeTransitionRef.current = false;
        });
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, numPages]);

  // ── Fraction-based scroll anchoring ────────────────────────────────────────
  // Whenever page heights change (late measurement, zoom, fit-page) re-pin the
  // viewport to the anchored content point so nothing visually shifts.
  useEffect(() => {
    if (mode !== 'continuous' || !restoredRef.current) return;
    const element = viewerRef.current;
    const anchor = anchorRef.current;
    if (!element || !anchor) return;
    if (performance.now() < suppressAnchorUntilRef.current) return;
    const top = offsetsRef.current[anchor.page - 1] ?? 0;
    const target = top + anchor.fraction * heightOf(anchor.page);
    if (Math.abs(element.scrollTop - target) > 1) {
      suppressAnchorUntilRef.current = performance.now() + 80;
      element.scrollTop = target;
    }
  }, [mode, offsets, heightOf]);

  // ── Horizontal centering on zoom / resize ──────────────────────────────────
  // When the rendered width changes (zoom, fit switch, container resize) and
  // the page is now wider than the viewport, it would start left-aligned with
  // its right side cut off. Center the visible slice once per width change;
  // any panning the user does afterwards is left untouched. Zooming back out
  // resets the horizontal offset so pages re-center under the toolbar.
  const lastCenterKeyRef = useRef('');
  useEffect(() => {
    const element = viewerRef.current;
    if (!element || container.width === 0) return;
    const key = `${Math.round(pageWidth)}x${container.width}`;
    if (lastCenterKeyRef.current === key) return;
    lastCenterKeyRef.current = key;
    const overflow = element.scrollWidth - element.clientWidth;
    if (overflow > 2) {
      element.scrollLeft = overflow / 2;
    } else if (element.scrollLeft !== 0) {
      element.scrollLeft = 0;
    }
  }, [pageWidth, container.width]);

  // ── Virtualization: track the scroll position (rAF-throttled) ──────────────
  useEffect(() => {
    if (mode !== 'continuous') return;
    const element = viewerRef.current;
    if (!element) return;

    const onScroll = () => {
      if (scrollRafRef.current != null) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = null;

        const scrollTop = element.scrollTop;
        const offsetsNow = offsetsRef.current;
        if (offsetsNow.length === 0) return;

        // Page containing the middle of the viewport (binary search).
        const middle = scrollTop + element.clientHeight / 2;
        let lo = 0;
        let hi = offsetsNow.length - 1;
        let current = 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (offsetsNow[mid] <= middle) {
            current = mid + 1;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }

        // Pages intersecting the render window (viewport ± buffer). The
        // window ALWAYS follows the scroll so pages mount promptly.
        const buffer = element.clientHeight * (isMobileViewport ? 0.6 : 1.0);
        const windowTop = scrollTop - buffer;
        const windowBottom = scrollTop + element.clientHeight + buffer;

        let first = current;
        while (first > 1 && offsetsNow[first - 2] > windowTop) first -= 1;
        let last = current;
        while (last < numPages && offsetsNow[last] < windowBottom) last += 1;
        // Always keep one page mounted beyond each edge of the viewport so a
        // scroll never reveals an empty placeholder while the next page
        // renders (progressive rendering).
        first = Math.max(1, first - 1);
        last = Math.min(numPages, last + 1);
        // Bound the mounted page count so zoomed-out views cannot mount
        // dozens of canvases at once.
        if (last - first + 1 > MAX_RENDER_WINDOW) {
          const overshoot = Math.ceil((last - first + 1 - MAX_RENDER_WINDOW) / 2);
          first += overshoot;
          last -= overshoot;
        }
        setRenderWindow((previous) =>
          previous.lo === first && previous.hi === last ? previous : { lo: first, hi: last }
        );

        // Page tracking + anchoring pause while a programmatic jump or mode
        // transition is settling — the position it computed from possibly
        // stale (unmeasured) offsets must not overwrite the jump's anchor.
        if (!restoredRef.current || modeTransitionRef.current) return;
        if (performance.now() < suppressAnchorUntilRef.current) return;

        const pageHeight = Math.max(1, heightOf(current));
        const pageTop = offsetsNow[current - 1] ?? 0;
        const fraction = Math.min(1, Math.max(0, (scrollTop - pageTop) / pageHeight));
        currentPageRef.current = current;
        fractionRef.current = fraction;
        anchorRef.current = { page: current, fraction };
        setPageNumber(current);
      });
    };

    onScroll();
    element.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      element.removeEventListener('scroll', onScroll);
      if (scrollRafRef.current != null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [mode, offsets, numPages, isMobileViewport, heightOf]);

  // ── Zoom controls ──────────────────────────────────────────────────────────
  const applyZoom = useCallback(
    (delta: number) => {
      const currentRatio = baseWidth > 0 ? pageWidth / baseWidth : 1;
      const next = Math.min(5, Math.max(0.35, +(currentRatio + delta).toFixed(2)));
      setFitMode('custom');
      setZoom(next);
    },
    [baseWidth, pageWidth]
  );

  const chooseFit = useCallback((next: FitMode) => {
    setFitMode(next);
    if (next === 'custom') setZoom(1);
  }, []);

  // ── Touch: pinch-zoom (both modes) + swipe (single mode) ───────────────────
  // Pinch updates are debounced (~140 ms trailing): every raw touchmove used
  // to commit a new width, remounting every visible canvas mid-gesture. On a
  // real phone that blanked pages constantly — "continuous scroll feels
  // broken". The label now settles in bursts and canvases re-render only when
  // the gesture pauses or ends (flush on touchend).
  const pinchCommitRef = useRef<{ timer: number | null; pending: number | null }>({
    timer: null,
    pending: null,
  });
  const commitPinchZoom = useCallback((value: number) => {
    setFitMode('custom');
    setZoom(value);
  }, []);
  const queuePinchZoom = useCallback(
    (value: number) => {
      const state = pinchCommitRef.current;
      state.pending = value;
      if (state.timer != null) return;
      state.timer = window.setTimeout(() => {
        state.timer = null;
        if (state.pending != null) {
          commitPinchZoom(state.pending);
          state.pending = null;
        }
      }, 140);
    },
    [commitPinchZoom]
  );
  const flushPinchZoom = useCallback(() => {
    const state = pinchCommitRef.current;
    if (state.timer != null) {
      window.clearTimeout(state.timer);
      state.timer = null;
    }
    if (state.pending != null) {
      commitPinchZoom(state.pending);
      state.pending = null;
    }
  }, [commitPinchZoom]);

  const handleViewerTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    if (event.touches.length === 2) {
      const [a, b] = [event.touches[0], event.touches[1]];
      pinchRef.current = {
        startDist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
        startRatio: baseWidth > 0 ? pageWidth / baseWidth : 1,
      };
      swipeStartRef.current = null;
    }
  };

  const handleViewerTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    const pinch = pinchRef.current;
    if (!pinch || event.touches.length !== 2) return;
    const [a, b] = [event.touches[0], event.touches[1]];
    const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1;
    const next = Math.min(5, Math.max(0.35, pinch.startRatio * (dist / pinch.startDist)));
    queuePinchZoom(+next.toFixed(3));
  };

  const handleViewerTouchEnd = () => {
    pinchRef.current = null;
    flushPinchZoom();
  };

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
    // Zoomed beyond fit width the same one-finger gesture pans the page
    // (touch-action pan-x) — it must not also turn the page.
    if (canPanX) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const minSwipeDistance = 55;
    if (Math.abs(deltaX) < minSwipeDistance || Math.abs(deltaX) < Math.abs(deltaY) * 1.25) {
      return;
    }
    if (deltaX < 0) {
      goToPage(pageNumber + 1);
    } else {
      goToPage(pageNumber - 1);
    }
  };

  // ── Search ─────────────────────────────────────────────────────────────────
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

  // ── Continuous-mode page slot render helper ────────────────────────────────
  const onFirstPageRendered = useCallback(() => setLoadStage('ready'), []);

  const fitButtons = [
    { mode: 'width' as FitMode, label: 'Fit width', icon: <MoveHorizontal className="h-4 w-4" />, testid: 'reader-fit-width' },
    { mode: 'page' as FitMode, label: 'Fit page', icon: <Maximize className="h-4 w-4" />, testid: 'reader-fit-page' },
    { mode: 'actual' as FitMode, label: 'Actual size', icon: <Ruler className="h-4 w-4" />, testid: 'reader-fit-actual' },
  ];

  const modeButton = (value: ReadingMode, label: string, icon: React.ReactNode, testid: string) => (
    <button
      onClick={() => onModeChange(value)}
      aria-pressed={mode === value}
      title={label}
      className={cn(
        'flex h-9 min-w-9 items-center justify-center gap-1 rounded-md px-2 text-xs transition-colors sm:h-8 sm:min-w-8 sm:text-[11px]',
        mode === value
          ? 'bg-primary text-primary-foreground'
          : 'text-muted-foreground hover:bg-secondary'
      )}
      data-testid={testid}
    >
      {icon}
      <span className="hidden lg:inline">{label}</span>
    </button>
  );

  const zoomPercent = Math.round((baseWidth > 0 ? pageWidth / baseWidth : 1) * 100);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col" data-testid="pdf-reader">
      {/* toolbar — wraps into two roomy rows on small screens */}
      <div
        className="flex flex-wrap items-center gap-1 border-b bg-card px-1.5 py-1.5 sm:gap-1.5 sm:px-2"
        data-testid="pdf-toolbar"
      >
        <div className="flex items-center gap-0.5">
          {modeButton('single', 'Single page', <Square className="h-4 w-4" />, 'reader-mode-single')}
          {modeButton('continuous', 'Scroll', <GalleryVertical className="h-4 w-4" />, 'reader-mode-continuous')}
        </div>

        <span className="mx-0.5 h-6 w-px bg-border" aria-hidden="true" />

        <div className="flex items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous page"
            className="h-9 w-9 sm:h-8 sm:w-8"
            onClick={() => goToPage(pageNumber - 1)}
            disabled={pageNumber <= 1}
          >
            <ChevronLeft />
          </Button>
          <div className="flex items-center gap-1 text-sm">
            <input
              ref={pageInputRef}
              aria-label="Page number"
              inputMode="numeric"
              className="h-9 w-10 rounded-md border bg-card px-1 text-center text-sm outline-none focus:ring-2 focus:ring-ring sm:h-8 sm:w-12"
              value={pageNumber}
              data-testid="reader-page-input"
              onChange={(event) => {
                const value = Number(event.target.value.replace(/\D/g, ''));
                if (Number.isFinite(value) && value >= 1) goToPage(value);
              }}
            />
            <span className="whitespace-nowrap text-muted-foreground">/ {numPages || '…'}</span>
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next page"
            className="h-9 w-9 sm:h-8 sm:w-8"
            onClick={() => goToPage(pageNumber + 1)}
            disabled={numPages > 0 && pageNumber >= numPages}
          >
            <ChevronRight />
          </Button>
        </div>

        {/* zoom lives in the ⋮ menu on phones: the inline group + page nav
            + mode toggles cannot fit one row on ≤430px, and the wrapped
            second row pushed the ⋮ trigger off-screen. */}
        <span className="mx-0.5 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />

        <div className="hidden items-center gap-0.5 sm:flex" data-testid="reader-zoom-group">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom out"
            className="h-9 w-9 sm:h-8 sm:w-8"
            onClick={() => applyZoom(-0.15)}
          >
            <Minus />
          </Button>
          <span
            className="w-12 text-center text-xs tabular-nums text-muted-foreground"
            data-testid="reader-zoom-label"
          >
            {zoomPercent}%
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom in"
            className="h-9 w-9 sm:h-8 sm:w-8"
            onClick={() => applyZoom(0.15)}
          >
            <Plus />
          </Button>
        </div>

        {/* desktop-only inline controls */}
        <span className="mx-0.5 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
        <div className="hidden items-center gap-0.5 sm:flex">
          {fitButtons.map((fit) => (
            <Button
              key={fit.mode}
              variant={fitMode === fit.mode ? 'secondary' : 'ghost'}
              size="icon"
              aria-label={fit.label}
              title={fit.label}
              className="h-8 w-8"
              onClick={() => chooseFit(fit.mode)}
              data-testid={fit.testid}
            >
              {fit.icon}
            </Button>
          ))}
        </div>
        {toc.length > 0 ? (
          <Button
            variant={tocOpen ? 'secondary' : 'ghost'}
            size="sm"
            className="hidden sm:inline-flex"
            onClick={() => setTocOpen((open) => !open)}
            data-testid="pdf-toc-button"
          >
            <List /> Contents
          </Button>
        ) : null}
        <Button
          variant={searchOpen ? 'secondary' : 'ghost'}
          size="sm"
          className="hidden sm:inline-flex"
          onClick={() => setSearchOpen((open) => !open)}
          data-testid="pdf-search-toggle"
        >
          <Search /> Search
        </Button>

        {/* mobile overflow menu */}
        <div className="flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-10 w-10 sm:hidden"
              aria-label="More reader options"
              data-testid="pdf-more-menu"
            >
              <EllipsisVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem onClick={() => applyZoom(0.15)} data-testid="reader-zoom-in-menu">
              <Plus /> Zoom in
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => applyZoom(-0.15)} data-testid="reader-zoom-out-menu">
              <Minus /> Zoom out
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {fitButtons.map((fit) => (
              <DropdownMenuItem
                key={fit.mode}
                onClick={() => chooseFit(fit.mode)}
                data-testid={`${fit.testid}-menu`}
              >
                {fit.icon}
                {fit.label}
                {fitMode === fit.mode ? <span className="ml-auto text-xs text-primary">✓</span> : null}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            {toc.length > 0 ? (
              <DropdownMenuItem onClick={() => setTocOpen(true)} data-testid="pdf-toc-button-menu">
                <List /> Contents
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={() => setSearchOpen(true)} data-testid="pdf-search-toggle-menu">
              <Search /> Search in document
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {/* table of contents */}
      {tocOpen && toc.length > 0 ? (
        <div className="max-h-48 overflow-y-auto border-b bg-secondary/50 p-2 thin-scroll" data-testid="pdf-toc-panel">
          <ul className="space-y-0.5">
            {toc.map((entry, index) => (
              <li key={`${entry.page}-${index}`}>
                <button
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-xs hover:bg-secondary sm:py-1"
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
              className="h-9 sm:h-8"
              data-testid="pdf-search-input"
            />
            <Button size="sm" variant="outline" className="h-9 sm:h-8" onClick={() => void runSearch()} disabled={searching || !query.trim()}>
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <CornerDownLeft className="h-4 w-4" />} Find
            </Button>
            {matches.length > 0 ? (
              <>
                <Button size="icon" variant="ghost" aria-label="Previous match" onClick={() => stepMatch(-1)}>
                  <ChevronLeft />
                </Button>
                <span className="text-xs text-muted-foreground">
                  {matchIndex + 1} / {matches.length}
                </span>
                <Button size="icon" variant="ghost" aria-label="Next match" onClick={() => stepMatch(1)}>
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
        className="min-h-0 min-w-0 flex-1 overscroll-contain overflow-auto bg-neutral-200 p-2 thin-scroll dark:bg-neutral-950 sm:p-4"
        style={{ touchAction: canPanX ? 'pan-x pan-y' : 'pan-y' }}
        data-testid="pdf-viewer"
        onTouchStart={handleViewerTouchStart}
        onTouchMove={handleViewerTouchMove}
        onTouchEnd={handleViewerTouchEnd}
        onTouchCancel={handleViewerTouchEnd}
      >
        {loadError ? (
          <div className="flex h-64 items-center justify-center text-sm text-destructive">{loadError}</div>
        ) : (
          <Document
            file={fileUrl}
            options={PDF_OPTIONS}
            onLoadSuccess={onDocumentLoadSuccess}
            onLoadError={onDocumentLoadError}
            onLoadProgress={({ loaded, total }) => {
              if (total > 0) setLoadPercent(Math.min(100, Math.round((loaded / total) * 100)));
            }}
            className={mode === 'continuous' ? '' : 'mx-auto w-fit'}
          >
            {container.width === 0 ? (
              // Wait for the container measurement before mounting any page:
              // pages mounted earlier would render at a guess width and then
              // re-render mid-flight, which leaves a blank first canvas.
              <div
                style={{ width: 320, height: Math.round(320 * DEFAULT_RATIO) }}
                className="mx-auto flex items-center justify-center rounded bg-card shadow-md"
              >
                <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
              </div>
            ) : mode === 'single' ? (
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
                {(() => {
                  const snapshot = canvasCacheRef.current.get(cacheKey(pageNumber, pageWidth));
                  if (snapshot && Math.abs(snapshot.width - pageWidth) < 2) {
                    return (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={snapshot.url}
                        alt={`Page ${pageNumber}`}
                        width={snapshot.width}
                        draggable={false}
                        className="block h-auto rounded shadow-md"
                      />
                    );
                  }
                  return (
                    <Page
                      key={cacheKey(pageNumber, pageWidth)}
                      className="mx-auto"
                      pageNumber={pageNumber}
                      width={pageWidth}
                      devicePixelRatio={pixelRatio}
                      renderTextLayer
                      renderAnnotationLayer
                      onRenderSuccess={() => {
                        setLoadStage('ready');
                        snapshotCurrentPage();
                      }}
                      loading={
                        <div
                          style={{
                            width: pageWidth,
                            height: Math.round(pageWidth * ratioOf(pageNumber)),
                          }}
                          className="flex items-center justify-center rounded bg-card shadow-md"
                        >
                          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        </div>
                      }
                    />
                  );
                })()}
              </div>
            ) : (
              <div className="mx-auto flex flex-col items-center" style={{ width: pageWidth }}>
                {Array.from({ length: Math.max(numPages, 1) }, (_, index) => index + 1).map((page) => {
                  const visible = page >= renderWindow.lo && page <= renderWindow.hi;
                  const snapshot = visible ? canvasCacheRef.current.get(cacheKey(page, pageWidth)) ?? null : null;
                  return (
                    <div
                      key={page}
                      data-page={page}
                      data-testid={`pdf-page-slot-${page}`}
                      style={{ marginBottom: PAGE_GAP }}
                      className="w-full"
                    >
                      <PageSlot
                        page={page}
                        visible={visible}
                        placeholderHeight={heightOf(page)}
                        pageWidth={pageWidth}
                        pixelRatio={pixelRatio}
                        snapshot={snapshot}
                        onRendered={onFirstPageRendered}
                      />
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
