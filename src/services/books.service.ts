import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import { MAX_FILE_SIZE_BYTES } from '@/lib/validation/schemas';
import { detectFormatFromName, validateFileContent } from '@/lib/books/formats';
import { metaFromFileName } from '@/lib/books/metadata';
import { extractPdf } from '@/lib/books/pdf-text';
import { extractEpub } from '@/lib/books/epub-text';
import type {
  Book,
  BookFile,
  BookFormat,
  BookListItem,
  BookRow,
  BookSource,
  BookWithMeta,
  IngestionJob,
  ReadingProgress,
  ReadingStatus,
} from '@/types';

export interface BookListFilters {
  q?: string;
  author?: string;
  genre?: string;
  format?: BookFormat;
  status?: ReadingProgress['status'];
  sort?: 'recent' | 'title' | 'author';
  limit?: number;
  offset?: number;
}

export interface BookDetail extends BookWithMeta {
  ingestion: IngestionJob | null;
  chunk_count: number;
}

export interface CreateBookInput {
  bookId: string;
  storagePath: string;
  fileName: string;
  fileSizeBytes: number;
  coverPath?: string;
  title?: string;
  author?: string;
  category?: string;
  description?: string;
}

export interface BookUpdateInput {
  title?: string;
  author?: string | null;
  description?: string | null;
  category?: string | null;
  isbn?: string | null;
  publisher?: string | null;
  publishedDate?: string | null;
  language?: string;
  pageCount?: number | null;
}

type RawBookQuery = Book & {
  book_files: BookFile[] | null;
  reading_progress: ReadingProgress | ReadingProgress[] | null;
};

type BookListRow = {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  cover_path: string | null;
  source: BookSource;
  page_count: number | null;
  created_at: string;
  book_files: { id: string; format: BookFormat; file_size_bytes: number | null }[] | null;
  reading_progress:
    | { status: ReadingStatus; progress_percent: number; last_read_at: string | null }[]
    | null;
};

/** PostgREST returns one-to-one embeds as object or array depending on inference. */
function normalizeProgress(raw: RawBookQuery['reading_progress']): ReadingProgress | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function toListItem(book: BookListRow): BookListItem {
  const files = book.book_files ?? [];
  const progress = Array.isArray(book.reading_progress)
    ? (book.reading_progress[0] ?? null)
    : book.reading_progress;
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    category: book.category,
    cover_path: book.cover_path,
    source: book.source,
    page_count: book.page_count,
    created_at: book.created_at,
    formats: files.map((file) => file.format),
    file_size_bytes: files.reduce((sum, file) => sum + (file.file_size_bytes ?? 0), 0),
    status: progress?.status ?? 'not_started',
    progress_percent: progress?.progress_percent ?? 0,
    last_read_at: progress?.last_read_at ?? null,
  };
}

/** PDF producers love junk titles like "Microsoft Word - draft.docx". */
function looksLikeRealTitle(title: string): boolean {
  if (title.length < 3 || title.length > 200) return false;
  return !/untitled|unknown|microsoft|(\.docx?|\.pdf)|indesign/i.test(title);
}

export async function listBooks(filters: BookListFilters = {}): Promise<BookListItem[]> {
  const supabase = createClient();

  let query = supabase
    .from('books')
    .select(
      'id, title, author, category, cover_path, source, page_count, created_at, book_files(id, format, file_size_bytes), reading_progress(status, progress_percent, last_read_at)'
    );

  const q = filters.q?.replace(/[,()%]/g, ' ').trim();
  if (q) {
    query = query.or(`title.ilike.%${q}%,author.ilike.%${q}%`);
  }
  if (filters.author) {
    query = query.ilike('author', `%${filters.author.replace(/[,()%]/g, ' ').trim()}%`);
  }
  if (filters.genre) {
    query = query.eq('category', filters.genre);
  }
  if (filters.format) {
    query = query.eq('book_files.format', filters.format);
  }

  // Pagination applies server-side. The status filter is pushed into SQL for
  // 'reading'/'completed' (embedded filter); 'not_started' keeps the JS filter
  // because "no progress row" cannot be expressed as an embedded match.
  const statusInDb = filters.status === 'reading' || filters.status === 'completed';
  if (filters.status === 'reading' || filters.status === 'completed') {
    query = query.eq('reading_progress.status', filters.status);
  }

  if (filters.limit !== undefined) {
    const offset = filters.offset ?? 0;
    query = query.range(offset, Math.max(offset + filters.limit - 1, offset));
  }

  switch (filters.sort ?? 'recent') {
    case 'title':
      query = query.order('title', { ascending: true });
      break;
    case 'author':
      query = query.order('author', { ascending: true, nullsFirst: false });
      break;
    default:
      query = query.order('created_at', { ascending: false });
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError(500, `Could not load your library: ${error.message}`, 'query_failed');
  }

  let items = (data ?? []).map(toListItem);
  if (!statusInDb && filters.status) {
    items = items.filter((item) => item.status === filters.status);
  }
  return items;
}

/** Exact number of books owned by the authenticated user (RLS-scoped). */
export async function countBooks(): Promise<number> {
  const supabase = createClient();
  const { count, error } = await supabase
    .from('books')
    .select('id', { count: 'exact', head: true });
  if (error) {
    throw new ApiError(500, 'Could not count your library.', 'query_failed');
  }
  return count ?? 0;
}

export async function getBookWithMeta(bookId: string): Promise<BookDetail> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from('books')
    .select('*, book_files(*), reading_progress(*)')
    .eq('id', bookId)
    .maybeSingle();
  if (error) throw new ApiError(500, 'Could not load the book.', 'query_failed');
  if (!data) throw new ApiError(404, 'Book not found.', 'not_found');

  const raw = data as RawBookQuery;
  const files = (raw.book_files ?? []).slice().sort((a, b) => a.format.localeCompare(b.format));
  const progress = normalizeProgress(raw.reading_progress);

  const [jobResult, chunkResult] = await Promise.all([
    supabase
      .from('ingestion_jobs')
      .select('*')
      .eq('book_id', bookId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('book_chunks')
      .select('id', { count: 'exact', head: true })
      .eq('book_id', bookId),
  ]);

  return {
    ...raw,
    files,
    progress,
    ingestion: jobResult.data ?? null,
    chunk_count: chunkResult.count ?? 0,
  };
}

/**
 * Register a book after its file was uploaded directly to Supabase Storage
 * from the browser. The server validates the storage path belongs to the
 * user, content-sniffs the file, and extracts metadata (title/author/pages).
 */
export async function createBookFromFile(userId: string, input: CreateBookInput): Promise<BookDetail> {
  if (!input.storagePath.startsWith(`${userId}/${input.bookId}/`)) {
    throw new ApiError(403, 'Storage path does not belong to your account.', 'forbidden');
  }

  const format = detectFormatFromName(input.fileName);
  if (!format) {
    throw new ApiError(400, 'Only PDF and EPUB files are supported.', 'unsupported_format');
  }

  const supabase = createClient();

  const { data: blob, error: downloadError } = await supabase.storage
    .from('book-files')
    .download(input.storagePath);
  if (downloadError || !blob) {
    throw new ApiError(
      404,
      'The uploaded file could not be found in storage. Please try uploading again.',
      'file_not_found'
    );
  }
  const buffer = Buffer.from(await blob.arrayBuffer());
  if (buffer.length > MAX_FILE_SIZE_BYTES) {
    throw new ApiError(413, 'File exceeds the 50 MB limit.', 'file_too_large');
  }
  validateFileContent(buffer, format);

  const fileNameMeta = metaFromFileName(input.fileName);
  let title = fileNameMeta.title;
  let author: string | null = fileNameMeta.author;
  let pageCount: number | null = null;
  let wordCount: number | null = null;

  if (format === 'pdf') {
    const extraction = await extractPdf(buffer, 1);
    pageCount = extraction.pageCount;
    if (!author && extraction.embeddedAuthor) author = extraction.embeddedAuthor.slice(0, 300);
    if (input.title?.trim()) {
      title = input.title.trim();
    } else if (extraction.embeddedTitle && looksLikeRealTitle(extraction.embeddedTitle)) {
      title = extraction.embeddedTitle.slice(0, 500);
    }
  } else {
    const extraction = await extractEpub(buffer, 4000);
    if (!author && extraction.author) author = extraction.author.slice(0, 300);
    if (input.title?.trim()) {
      title = input.title.trim();
    } else if (extraction.title && looksLikeRealTitle(extraction.title)) {
      title = extraction.title.slice(0, 500);
    }
  }

  const { data: book, error: bookError } = await supabase
    .from('books')
    .insert({
      id: input.bookId,
      user_id: userId,
      title,
      author,
      description: input.description ?? null,
      category: input.category ?? null,
      cover_path: input.coverPath ?? null,
      source: 'upload',
      page_count: pageCount,
    })
    .select('*')
    .single();
  if (bookError) {
    throw new ApiError(500, `Could not create the book record: ${bookError.message}`, 'insert_failed');
  }

  const { data: file, error: fileError } = await supabase
    .from('book_files')
    .insert({
      book_id: input.bookId,
      user_id: userId,
      storage_path: input.storagePath,
      format,
      file_size_bytes: input.fileSizeBytes,
      page_count: pageCount,
      word_count: wordCount,
    })
    .select('*')
    .single();
  if (fileError) {
    // Roll back the half-created book so the library stays clean.
    await supabase.from('books').delete().eq('id', input.bookId);
    throw new ApiError(500, `Could not register the file: ${fileError.message}`, 'insert_failed');
  }

  return {
    ...book,
    files: [file],
    progress: null,
    ingestion: null,
    chunk_count: 0,
  };
}

export async function updateBook(bookId: string, patch: BookUpdateInput): Promise<Book> {
  const supabase = createClient();

  const update: Partial<BookRow> = {};
  if (patch.title !== undefined) update.title = patch.title;
  if (patch.author !== undefined) update.author = patch.author;
  if (patch.description !== undefined) update.description = patch.description;
  if (patch.category !== undefined) update.category = patch.category;
  if (patch.isbn !== undefined) update.isbn = patch.isbn;
  if (patch.publisher !== undefined) update.publisher = patch.publisher;
  if (patch.publishedDate !== undefined) update.published_date = patch.publishedDate;
  if (patch.language !== undefined) update.language = patch.language;
  if (patch.pageCount !== undefined) update.page_count = patch.pageCount;

  const { data, error } = await supabase
    .from('books')
    .update(update)
    .eq('id', bookId)
    .select('*')
    .maybeSingle();
  if (error) throw new ApiError(500, `Could not update the book: ${error.message}`, 'update_failed');
  if (!data) throw new ApiError(404, 'Book not found.', 'not_found');
  return data;
}

export async function deleteBook(bookId: string): Promise<{ deleted: true }> {
  const supabase = createClient();

  const { data: book, error } = await supabase
    .from('books')
    .select('id, cover_path, book_files(storage_path)')
    .eq('id', bookId)
    .maybeSingle();
  if (error) throw new ApiError(500, 'Could not look up the book.', 'query_failed');
  if (!book) throw new ApiError(404, 'Book not found.', 'not_found');

  const { error: deleteError } = await supabase.from('books').delete().eq('id', bookId);
  if (deleteError) {
    throw new ApiError(500, `Could not delete the book: ${deleteError.message}`, 'delete_failed');
  }

  // Best-effort cleanup of the private objects; rows are already gone.
  const filePaths = (book.book_files ?? []).map((file) => file.storage_path);
  if (filePaths.length > 0) {
    const { error: storageError } = await supabase.storage.from('book-files').remove(filePaths);
    if (storageError) console.error('[books] storage cleanup failed:', storageError.message);
  }
  if (book.cover_path) {
    const { error: coverError } = await supabase.storage.from('book-covers').remove([book.cover_path]);
    if (coverError) console.error('[books] cover cleanup failed:', coverError.message);
  }

  return { deleted: true };
}

/** Short-lived signed URL for reading/downloading a private book file. */
export async function getBookFileUrl(
  bookId: string,
  fileId?: string
): Promise<{ url: string; file: Pick<BookFile, 'id' | 'format' | 'page_count'> }> {
  const supabase = createClient();

  let query = supabase
    .from('book_files')
    .select('id, storage_path, format, page_count')
    .eq('book_id', bookId);
  if (fileId) query = query.eq('id', fileId);

  const { data: file, error } = await query.limit(1).maybeSingle();
  if (error) throw new ApiError(500, 'Could not look up the file.', 'query_failed');
  if (!file) throw new ApiError(404, 'This book has no readable file. Upload a PDF or EPUB first.', 'not_found');

  const { data: signed, error: signError } = await supabase.storage
    .from('book-files')
    .createSignedUrl(file.storage_path, 600);
  if (signError || !signed) {
    throw new ApiError(502, 'Could not create a secure download link.', 'signing_failed');
  }
  return { url: signed.signedUrl, file: { id: file.id, format: file.format, page_count: file.page_count } };
}

export async function getBookCoverUrl(bookId: string): Promise<string | null> {
  const supabase = createClient();

  const { data: book } = await supabase
    .from('books')
    .select('cover_path')
    .eq('id', bookId)
    .maybeSingle();
  if (!book?.cover_path) return null;

  const { data: signed, error } = await supabase.storage
    .from('book-covers')
    .createSignedUrl(book.cover_path, 3600);
  if (error || !signed) return null;
  return signed.signedUrl;
}

/** Distinct categories for the library filter dropdown. */
export async function listGenres(): Promise<string[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from('books')
    .select('category')
    .not('category', 'is', null);
  const genres = new Set<string>();
  for (const row of data ?? []) {
    if (row.category) genres.add(row.category);
  }
  return [...genres].sort();
}
