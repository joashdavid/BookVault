'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import ePub from 'epubjs';
import type { Book as EpubBook, Rendition, TocEntry } from 'epubjs';
import {
  Bookmark as BookmarkIcon,
  ChevronLeft,
  ChevronRight,
  List,
  Loader2,
  Minus,
  Plus,
  Type,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn } from '@/lib/utils';

export interface EpubReaderProps {
  fileUrl: string;
  initialCfi?: string;
  onPositionChange: (cfi: string, percent: number, spineIndex?: number, href?: string) => void;
  onAddHighlight: (cfiRange: string, text: string) => Promise<boolean>;
  onAddBookmark: (cfi: string, chapterTitle: string | null) => void;
}

type ReaderTheme = 'light' | 'sepia' | 'dark';

const THEME_STYLES: Record<ReaderTheme, Record<string, Record<string, string>>> = {
  light: {
    body: { background: '#ffffff', color: '#1c1917' },
    'p, div, span': { 'line-height': '1.6 !important' },
  },
  sepia: {
    body: { background: '#f8ecd9', color: '#43341f' },
    'p, div, span': { 'line-height': '1.6 !important' },
  },
  dark: {
    body: { background: '#17171a', color: '#e4e4e7' },
    'p, div, span': { 'line-height': '1.6 !important' },
  },
};

const HIGHLIGHT_COLORS: Record<BookNoteColor, string> = {
  yellow: '#facc15',
  green: '#4ade80',
  blue: '#60a5fa',
  pink: '#f472b6',
};

type BookNoteColor = 'yellow' | 'green' | 'blue' | 'pink';

function flattenToc(entries: TocEntry[], depth = 0): { label: string; href: string; depth: number }[] {
  const result: { label: string; href: string; depth: number }[] = [];
  for (const entry of entries) {
    result.push({ label: entry.label, href: entry.href, depth });
    if (entry.subitems?.length) {
      result.push(...flattenToc(entry.subitems, depth + 1));
    }
  }
  return result;
}

/**
 * EPUB reader on epub.js: chapter navigation, typography controls, reading
 * themes, selection highlights, bookmarks and saved position (CFI).
 */
export function EpubReader({
  fileUrl,
  initialCfi,
  onPositionChange,
  onAddHighlight,
  onAddBookmark,
}: EpubReaderProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const bookRef = useRef<EpubBook | null>(null);
  const renditionRef = useRef<Rendition | null>(null);
  const [loading, setLoading] = useState(true);
  const [toc, setToc] = useState<{ label: string; href: string; depth: number }[]>([]);
  const [tocOpen, setTocOpen] = useState(false);
  const [chapter, setChapter] = useState<string | null>(null);
  const [fontSize, setFontSize] = useState(18);
  const [lineHeight, setLineHeight] = useState(1.6);
  const [theme, setTheme] = useState<ReaderTheme>('light');
  const [currentCfi, setCurrentCfi] = useState<string | undefined>(initialCfi);
  const [percent, setPercent] = useState(0);
  const [selection, setSelection] = useState<{ cfiRange: string; text: string } | null>(null);
  const [highlighting, setHighlighting] = useState(false);

  // Boot the rendition once.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;

    const book = ePub(fileUrl);
    const rendition = book.renderTo(element, {
      width: '100%',
      height: '100%',
      spread: 'none',
      flow: 'paginated',
    });
    bookRef.current = book;
    renditionRef.current = rendition;

    (Object.keys(THEME_STYLES) as ReaderTheme[]).forEach((name) => {
      rendition.themes.register(`rv-${name}`, THEME_STYLES[name]);
    });
    rendition.themes.select('rv-light');
    rendition.themes.fontSize(`${fontSize}px`);

    let cancelled = false;
    rendition
      .display(initialCfi || undefined)
      .then(() => {
        if (!cancelled) setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    rendition.on('relocated', (location: { start: { cfi: string; href?: string; percentage?: number } }) => {
      if (cancelled) return;
      const cfi = location.start.cfi;
      setCurrentCfi(cfi);
      let nextPercent = 0;
      const fromLocations = book.locations.percentageFromCfi(cfi);
      if (fromLocations != null && Number.isFinite(fromLocations)) {
        nextPercent = fromLocations * 100;
      } else if (typeof location.start.percentage === 'number') {
        nextPercent = location.start.percentage * 100;
      }
      if (location.start.href) {
        const entry = flattenToc(toc).find((item) => item.href.includes(location.start.href ?? ''));
        if (entry) setChapter(entry.label);
      }
      // persist (debounced by parent consumers is unnecessary — CFI changes only on nav)
      onPositionChange(cfi, Math.min(100, Math.max(0, nextPercent)), undefined, location.start.href);
    });

    rendition.on('selected', (cfiRange: string, contents: { window: Window }) => {
      if (cancelled) return;
      const selected = contents.window.getSelection();
      const text = selected ? selected.toString() : '';
      if (text && text.trim().length > 0) {
        setSelection({ cfiRange, text: text.trim() });
      }
    });

    book.ready
      .then(() => book.loaded.navigation)
      .then((navigation) => {
        if (!cancelled) setToc(flattenToc(navigation.toc));
      })
      .catch(() => undefined);

    // Locations generation can take a while on big books — run in background.
    void book.ready
      .then(() => book.locations.generate(1024))
      .catch(() => undefined);

    return () => {
      cancelled = true;
      rendition.destroy();
      book.destroy();
      bookRef.current = null;
      renditionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileUrl]);

  // Typography + theme are applied imperatively.
  useEffect(() => {
    renditionRef.current?.themes.fontSize(`${fontSize}px`);
  }, [fontSize]);

  useEffect(() => {
    renditionRef.current?.themes.override('line-height', String(lineHeight), true);
  }, [lineHeight]);

  useEffect(() => {
    renditionRef.current?.themes.select(`rv-${theme}`);
  }, [theme]);

  const navigate = useCallback((target: string) => {
    void renditionRef.current?.display(target);
    setTocOpen(false);
  }, []);

  const applyHighlight = useCallback(
    async (color: BookNoteColor) => {
      if (!selection) return;
      setHighlighting(true);
      const ok = await onAddHighlight(selection.cfiRange, selection.text);
      if (ok && renditionRef.current) {
        renditionRef.current.annotations.add(
          'highlight',
          selection.cfiRange,
          {},
          undefined,
          'epub-highlight',
          { fill: HIGHLIGHT_COLORS[color], 'fill-opacity': '0.35', 'mix-blend-mode': 'multiply' }
        );
      }
      setHighlighting(false);
      setSelection(null);
    },
    [selection, onAddHighlight]
  );

  const addBookmark = useCallback(() => {
    if (currentCfi) {
      onAddBookmark(currentCfi, chapter);
    }
  }, [currentCfi, chapter, onAddBookmark]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col" data-testid="epub-reader">
      {/* toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 border-b bg-card px-2 py-1.5">
        <Button variant="ghost" size="sm" onClick={() => setTocOpen(true)} data-testid="epub-toc-button">
          <List /> Contents
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Previous page" onClick={() => renditionRef.current?.prev()}>
          <ChevronLeft />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Next page" onClick={() => renditionRef.current?.next()}>
          <ChevronRight />
        </Button>
        <Button variant="ghost" size="sm" onClick={addBookmark} data-testid="epub-bookmark-button">
          <BookmarkIcon /> Bookmark
        </Button>

        <span className="mx-1 h-5 w-px bg-border" aria-hidden="true" />

        <Button variant="ghost" size="icon-sm" aria-label="Smaller text" onClick={() => setFontSize((size) => Math.max(13, size - 1))}>
          <Minus />
        </Button>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" aria-label={`Font size ${fontSize}px`}>
          <Type className="h-3.5 w-3.5" /> {fontSize}px
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="Larger text" onClick={() => setFontSize((size) => Math.min(26, size + 1))}>
          <Plus />
        </Button>

        <Select
          value={String(lineHeight)}
          onValueChange={(value) => setLineHeight(Number(value))}
        >
          <SelectTrigger className="h-8 w-[110px]" aria-label="Line spacing">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="1.4">Compact</SelectItem>
            <SelectItem value="1.6">Comfortable</SelectItem>
            <SelectItem value="1.9">Relaxed</SelectItem>
          </SelectContent>
        </Select>

        <Select value={theme} onValueChange={(value) => setTheme(value as ReaderTheme)}>
          <SelectTrigger className="h-8 w-[110px]" aria-label="Reading theme">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="light">Light</SelectItem>
            <SelectItem value="sepia">Sepia</SelectItem>
            <SelectItem value="dark">Dark</SelectItem>
          </SelectContent>
        </Select>

        <span className="ml-auto pr-1 text-xs text-muted-foreground">
          {chapter ? `${truncateChapter(chapter)} · ` : ''}
          {Math.round(percent)}%
        </span>
      </div>

      {/* selection toolbar */}
      {selection ? (
        <div
          className="absolute left-1/2 top-14 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border bg-card px-3 py-1.5 shadow-lg"
          data-testid="epub-selection-toolbar"
        >
          <span className="max-w-[220px] truncate text-xs text-muted-foreground">“{selection.text.slice(0, 60)}…”</span>
          {(Object.keys(HIGHLIGHT_COLORS) as BookNoteColor[]).map((color) => (
            <button
              key={color}
              aria-label={`Highlight ${color}`}
              disabled={highlighting}
              className={cn('h-5 w-5 rounded-full border border-black/10', highlighting && 'opacity-50')}
              style={{ background: HIGHLIGHT_COLORS[color] }}
              onClick={() => void applyHighlight(color)}
            />
          ))}
          <Button size="sm" variant="secondary" onClick={() => setSelection(null)} disabled={highlighting}>
            Cancel
          </Button>
        </div>
      ) : null}

      {/* TOC drawer */}
      {tocOpen ? (
        <div className="absolute inset-0 z-30 flex">
          <div className="flex-1 bg-black/40" onClick={() => setTocOpen(false)} aria-hidden="true" />
          <div className="w-72 border-l bg-card shadow-xl" data-testid="epub-toc">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <p className="text-sm font-semibold">Table of contents</p>
              <Button variant="ghost" size="icon-sm" aria-label="Close contents" onClick={() => setTocOpen(false)}>
                <ChevronRight />
              </Button>
            </div>
            <div className="max-h-[calc(100%-3rem)] overflow-y-auto thin-scroll p-2">
              {toc.length === 0 ? (
                <p className="px-2 py-3 text-sm text-muted-foreground">This book has no table of contents.</p>
              ) : (
                toc.map((item, index) => (
                  <button
                    key={`${item.href}-${index}`}
                    className="block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary"
                    style={{ paddingLeft: `${8 + item.depth * 14}px` }}
                    onClick={() => navigate(item.href)}
                  >
                    <span className="line-clamp-2">{item.label}</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* rendition */}
      <div className="relative flex-1 overflow-hidden reader-surface">
        {loading ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-card/80 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin" /> Opening book…
          </div>
        ) : null}
        <div ref={containerRef} className="h-full w-full" />
      </div>
    </div>
  );
}

function truncateChapter(label: string): string {
  return label.length > 28 ? `${label.slice(0, 28)}…` : label;
}
