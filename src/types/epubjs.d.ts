/**
 * Minimal type surface for epubjs (the package does not ship TypeScript
 * declarations). Only what BookVault uses is declared.
 */
declare module 'epubjs' {
  export interface TocEntry {
    id?: string;
    href: string;
    label: string;
    subitems?: TocEntry[];
  }

  export interface RenditionLocation {
    start: { cfi: string; href?: string; page?: number; percentage?: number; displayed?: { page: number; total: number } };
    end: { cfi: string };
    percentage?: number;
    location?: number;
  }

  export interface AnnotationOptions {
    [key: string]: unknown;
  }

  export interface Rendition {
    display(target?: string | number | { cfi?: string; href?: string }): Promise<RenditionLocation>;
    on(event: 'relocated', handler: (location: RenditionLocation) => void): void;
    on(event: 'selected', handler: (cfiRange: string, contents: Contents) => void): void;
    on(event: string, handler: (...args: unknown[]) => void): void;
    themes: {
      register(name: string, theme: Record<string, Record<string, string>>): void;
      select(name: string): void;
      fontSize(size: string): void;
      override(key: string, value: string, priority?: boolean): void;
    };
    annotations: {
      add(
        type: 'highlight' | 'underline' | 'mark',
        cfiRange: string,
        data: AnnotationOptions,
        cb?: () => void,
        className?: string,
        styles?: Record<string, string>
      ): void;
      remove(cfiRange: string, type: string): void;
    };
    currentLocation(): RenditionLocation;
    prev(): void;
    next(): void;
    destroy(): void;
  }

  export interface Contents {
    window: Window;
    document: Document;
    on(event: string, handler: (...args: unknown[]) => void): void;
    off(event: string): void;
  }

  export interface Book {
    ready: Promise<Book>;
    loaded: {
      navigation: Promise<{ toc: TocEntry[] }>;
      metadata: Promise<{ title?: string; creator?: string; [key: string]: unknown }>;
      spine: Promise<{ length: number; items: { href: string; idref: string; index: number }[] }>;
    };
    spine: {
      items: { href: string; index: number }[];
      get(target: string | number): { href: string } | undefined;
    };
    locations: {
      generate(charsPerBreak?: number): Promise<number>;
      percentageFromCfi(cfi: string): number | undefined;
      cfiFromPercentage(percent: number): string | undefined;
    };
    renderTo(element: HTMLElement | string, options: Record<string, unknown>): Rendition;
    destroy(): void;
  }

  export function ePub(urlOrData?: string, options?: Record<string, unknown>): Book;

  // The runtime package is CommonJS with a default export.
  export default ePub;
}
