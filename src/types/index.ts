import type {
  BookFileRow,
  BookNoteRow,
  BookRow,
  BookmarkRow,
  BookmarkColor,
  BookFormat,
  BookSource,
  CollectionRow,
  IngestionJobRow,
  Json,
  NoteColor,
  ProfileRow,
  ReadingProgressRow,
  ReadingSessionRow,
  ReadingStatus,
} from './database.types';

export * from './database.types';

/** Format-specific resume position stored in reading_progress.position. */
export interface PdfPosition {
  type: 'pdf';
  page: number;
  /** Zoom multiplier where 1 = fit width. */
  scale?: number;
  /** Which zoom basis was active (fit width / fit page / actual size / custom). */
  fit?: 'width' | 'page' | 'actual' | 'custom';
  /** 0..1 position inside the page, for exact percent + mid-page restore. */
  fraction?: number;
}

export interface EpubPosition {
  type: 'epub';
  cfi?: string;
  spineIndex?: number;
  href?: string;
}

/** Rows may hold {} before the first position write. */
export type BookPosition = Partial<PdfPosition> | Partial<EpubPosition>;

export interface ExternalLinks {
  preview_url?: string;
  read_url?: string;
  borrow_url?: string;
  buy_url?: string;
  web_url?: string;
}

export type Profile = ProfileRow;
export type Book = BookRow;
export type BookFile = BookFileRow;
export type Collection = CollectionRow;
export type ReadingProgress = ReadingProgressRow;
export type ReadingSession = ReadingSessionRow;
export type Bookmark = BookmarkRow;
export type BookNote = BookNoteRow;
export type IngestionJob = IngestionJobRow;

/** Book joined with its files + progress — the shape used across the UI. */
export interface BookWithMeta extends Book {
  files: BookFile[];
  progress: ReadingProgress | null;
}

/** Lightweight row for grids/lists. */
export interface BookListItem {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  cover_path: string | null;
  source: BookSource;
  page_count: number | null;
  created_at: string;
  formats: BookFormat[];
  file_size_bytes: number;
  status: ReadingStatus;
  progress_percent: number;
  last_read_at: string | null;
}

export interface CollectionWithMeta extends Collection {
  book_count: number;
  sample_books: { id: string; title: string; cover_path: string | null }[];
}

export interface DashboardStats {
  total_books: number;
  currently_reading: number;
  completed: number;
  total_reading_seconds: number;
  total_notes: number;
  total_bookmarks: number;
}

export interface ActivityItem {
  type: 'import' | 'completed' | 'reading' | 'bookmark' | 'note';
  book_id: string;
  book_title: string;
  detail: string;
  at: string;
}

export type DiscoverySource = 'google_books' | 'open_library' | 'gutenberg';

export interface DiscoveredBook {
  source: DiscoverySource;
  source_id: string;
  title: string;
  authors: string[];
  description: string | null;
  cover_url: string | null;
  published_date: string | null;
  publisher: string | null;
  isbn: string | null;
  language: string;
  page_count: number | null;
  /** Format → direct download URL. Only populated when the source explicitly allows it. */
  downloads: Partial<Record<'pdf' | 'epub' | 'text', string>>;
  is_downloadable: boolean;
  ebook_available: boolean;
  /** Legitimate preview / read / borrow / purchase destinations. */
  links: ExternalLinks & { web_url?: string };
}

export interface Citation {
  index: number;
  book_id: string;
  book_title: string;
  page_number: number | null;
  chapter_title: string | null;
  snippet: string;
  similarity: number;
}

export interface AiAnswer {
  answer: string;
  citations: Citation[];
}

export interface RetrievedChunk {
  id: string;
  book_id: string;
  content: string;
  page_number: number | null;
  chapter_index: number | null;
  chapter_title: string | null;
  similarity: number;
  book_title: string;
}

export type IngestPhase = 'queued' | 'downloading' | 'extracting' | 'chunking' | 'embedding' | 'saving' | 'completed' | 'failed';

export interface IngestStatus {
  jobId: string | null;
  status: IngestionJob['status'] | 'not_started';
  progress: number;
  phase: IngestPhase;
  chunksCreated: number | null;
  error: string | null;
  aiConfigured: boolean;
}

export type { BookmarkColor, NoteColor, BookFormat, BookSource, ReadingStatus, Json };
