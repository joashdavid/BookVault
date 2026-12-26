/**
 * Book discovery across three public catalogues:
 *  - Google Books  (metadata + previews; no file downloads — their formats are
 *                   preview/DRM-gated, so we only link to the source page)
 *  - Open Library  (metadata + lending links)
 *  - Project Gutenberg (public domain → real EPUB/PDF downloads allowed)
 *
 * Nothing here scrapes unlicensed sources: every download URL comes from the
 * catalogue's own API response, and only public-domain Gutenberg files are
 * fetched into the user's private storage.
 */
import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import { downloadExternalFile, uploadToUserBucket, stripHtmlTags } from './storage.service';
import type { DiscoveredBook, DiscoverySource } from '@/types';

const FETCH_TIMEOUT_MS = 15_000;
const MAX_IMPORT_BYTES = 50 * 1024 * 1024;
const MAX_COVER_BYTES = 5 * 1024 * 1024;

async function fetchJson<T>(url: string): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

// ── Google Books ─────────────────────────────────────────────────────────────

interface GoogleVolume {
  id: string;
  volumeInfo?: {
    title?: string;
    subtitle?: string;
    authors?: string[];
    description?: string;
    publisher?: string;
    publishedDate?: string;
    pageCount?: number;
    language?: string;
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: { type?: string; identifier?: string }[];
  };
  accessInfo?: {
    epub?: { isAvailable?: boolean };
    pdf?: { isAvailable?: boolean };
  };
}

export async function searchGoogleBooks(query: string): Promise<DiscoveredBook[]> {
  const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
  const url =
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(query)}` +
    `&maxResults=20&printType=books${apiKey ? `&key=${apiKey}` : ''}`;
  const data = await fetchJson<{ items?: GoogleVolume[] }>(url);

  return (data.items ?? [])
    .filter((volume): volume is GoogleVolume & { volumeInfo: { title: string } } =>
      Boolean(volume.volumeInfo?.title)
    )
    .map((volume) => {
      const info = volume.volumeInfo ?? {};
      const thumbnail = info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null;
      const isbn =
        info.industryIdentifiers?.find((id) => id.type === 'ISBN_13')?.identifier ??
        info.industryIdentifiers?.find((id) => id.type === 'ISBN_10')?.identifier ??
        null;
      return {
        source: 'google_books' as const,
        source_id: volume.id,
        title: info.title,
        authors: info.authors ?? [],
        description: info.description ? stripHtmlTags(info.description) : null,
        cover_url: thumbnail ? thumbnail.replace(/^http:/, 'https:') : null,
        published_date: info.publishedDate ?? null,
        publisher: info.publisher ?? null,
        isbn,
        language: info.language ?? 'en',
        page_count: info.pageCount ?? null,
        downloads: {},
        // Google's EPUB/PDF flags describe preview availability; the files are
        // ACS-DRM or preview-only, so we never treat them as direct downloads.
        is_downloadable: false,
        ebook_available:
          Boolean(volume.accessInfo?.epub?.isAvailable) || Boolean(volume.accessInfo?.pdf?.isAvailable),
        links: {
          web_url: `https://books.google.com/books?id=${volume.id}`,
          preview_url: `https://books.google.com/books?id=${volume.id}&hl=en`,
        },
      };
    });
}

// ── Open Library ─────────────────────────────────────────────────────────────

interface OpenLibraryDoc {
  key: string;
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  publisher?: string[];
  isbn?: string[];
  cover_i?: number;
  language?: string[];
  ebook_access?: 'public' | 'borrowable' | 'printdisabled' | 'no_ebook';
  number_of_pages_median?: number;
}

const OL_FIELDS =
  'key,title,author_name,first_publish_year,publisher,isbn,cover_i,language,ebook_access,number_of_pages_median';

export async function searchOpenLibrary(query: string): Promise<DiscoveredBook[]> {
  const url =
    `https://openlibrary.org/search.json?q=${encodeURIComponent(query)}` +
    `&limit=20&fields=${OL_FIELDS}`;
  const data = await fetchJson<{ docs?: OpenLibraryDoc[] }>(url);

  return (data.docs ?? [])
    .filter((doc): doc is OpenLibraryDoc & { title: string } => Boolean(doc.title))
    .map((doc) => {
      const workId = doc.key.replace('/works/', '');
      const ebookAccess = doc.ebook_access ?? 'no_ebook';
      return {
        source: 'open_library' as const,
        source_id: workId,
        title: doc.title,
        authors: doc.author_name?.slice(0, 4) ?? [],
        description: null,
        cover_url: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-M.jpg` : null,
        published_date: doc.first_publish_year ? String(doc.first_publish_year) : null,
        publisher: doc.publisher?.[0] ?? null,
        isbn: doc.isbn?.find((code) => code.length === 13) ?? null,
        language: doc.language?.[0] ?? 'en',
        page_count: doc.number_of_pages_median ?? null,
        downloads: {},
        // Open Library ebooks are lending-only; we link, never fetch.
        is_downloadable: false,
        ebook_available: ebookAccess === 'public' || ebookAccess === 'borrowable',
        links: {
          web_url: `https://openlibrary.org/works/${workId}`,
          preview_url: `https://openlibrary.org/works/${workId}`,
          borrow_url:
            ebookAccess === 'borrowable' ? `https://openlibrary.org/works/${workId}` : undefined,
        },
      };
    });
}

// ── Project Gutenberg ────────────────────────────────────────────────────────

interface GutenbergBook {
  id: number;
  title?: string;
  authors?: { name?: string; birth_year?: number | null; death_year?: number | null }[];
  summaries?: string[];
  formats?: Record<string, string>;
  copyright?: boolean | null;
  languages?: string[];
}

function pickFormat(formats: Record<string, string> | undefined, prefix: string): string | null {
  if (!formats) return null;
  const key = Object.keys(formats).find((key) => key.toLowerCase().startsWith(prefix));
  return key ? formats[key] : null;
}

function mapGutenberg(book: GutenbergBook): DiscoveredBook {
  const epubUrl = pickFormat(book.formats, 'application/epub+zip');
  const pdfUrl = pickFormat(book.formats, 'application/pdf');
  const downloads: DiscoveredBook['downloads'] = {};
  // Gutenberg only hosts public-domain works; its API says so explicitly.
  const publicDomain = book.copyright === false;
  if (publicDomain && epubUrl) downloads.epub = epubUrl;
  if (publicDomain && pdfUrl) downloads.pdf = pdfUrl;

  return {
    source: 'gutenberg',
    source_id: String(book.id),
    title: book.title ?? 'Untitled',
    authors: (book.authors ?? []).map((author) => author.name ?? '').filter(Boolean),
    description: book.summaries?.[0] ? stripHtmlTags(book.summaries[0]) : null,
    cover_url: pickFormat(book.formats, 'image/jpeg'),
    published_date: null,
    publisher: 'Project Gutenberg',
    isbn: null,
    language: book.languages?.[0] ?? 'en',
    page_count: null,
    downloads,
    is_downloadable: Boolean(downloads.epub || downloads.pdf),
    ebook_available: true,
    links: {
      web_url: `https://www.gutenberg.org/ebooks/${book.id}`,
      read_url: pickFormat(book.formats, 'text/html') ?? undefined,
    },
  };
}

export async function searchGutenberg(query: string): Promise<DiscoveredBook[]> {
  const url = `https://gutendex.com/books?search=${encodeURIComponent(query)}`;
  const data = await fetchJson<{ results?: GutenbergBook[] }>(url);
  return (data.results ?? []).slice(0, 20).map(mapGutenberg);
}

export interface DiscoveryResponse {
  results: DiscoveredBook[];
  warnings: string[];
}

const SOURCE_LABELS: Record<DiscoverySource, string> = {
  google_books: 'Google Books',
  open_library: 'Open Library',
  gutenberg: 'Project Gutenberg',
};

export async function searchDiscovery(
  query: string,
  source: 'all' | DiscoverySource
): Promise<DiscoveryResponse> {
  const tasks: { source: DiscoverySource; run: Promise<DiscoveredBook[]> }[] = [];
  if (source === 'all' || source === 'google_books') {
    tasks.push({ source: 'google_books', run: searchGoogleBooks(query) });
  }
  if (source === 'all' || source === 'open_library') {
    tasks.push({ source: 'open_library', run: searchOpenLibrary(query) });
  }
  if (source === 'all' || source === 'gutenberg') {
    tasks.push({ source: 'gutenberg', run: searchGutenberg(query) });
  }

  const settled = await Promise.allSettled(tasks.map((task) => task.run));
  const results: DiscoveredBook[] = [];
  const warnings: string[] = [];

  settled.forEach((result, index) => {
    const task = tasks[index];
    if (result.status === 'fulfilled') {
      results.push(...result.value);
    } else {
      warnings.push(`${SOURCE_LABELS[task.source]} is unavailable right now.`);
    }
  });

  // Deduplicate by normalized title + first author across sources.
  const seen = new Set<string>();
  const unique = results.filter((book) => {
    const key = `${book.title.toLowerCase()}|${(book.authors[0] ?? '').toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { results: unique.slice(0, 40), warnings };
}

// ── Importing ────────────────────────────────────────────────────────────────

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'book'
  );
}

async function ensureNotDuplicate(source: DiscoverySource, sourceId: string): Promise<void> {
  const supabase = createClient();
  const { data } = await supabase
    .from('books')
    .select('id')
    .eq('source', source)
    .eq('source_id', sourceId)
    .maybeSingle();
  if (data) {
    throw new ApiError(409, 'This book is already in your library.', 'duplicate_book');
  }
}

async function importCover(coverUrl: string | null, userId: string, bookId: string): Promise<string | null> {
  if (!coverUrl) return null;
  try {
    const { buffer, contentType } = await downloadExternalFile(coverUrl, MAX_COVER_BYTES);
    const type = contentType?.startsWith('image/') ? contentType : 'image/jpeg';
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${userId}/${bookId}/cover.${ext}`;
    await uploadToUserBucket('book-covers', path, buffer, type);
    return path;
  } catch {
    return null; // covers are cosmetic — never fail the import for one
  }
}

export interface ImportResult {
  bookId: string;
  hasFile: boolean;
  title: string;
}

/**
 * Gutenberg: download the public-domain file into the user's private bucket
 * and create book + book_file rows.
 */
export async function importGutenbergBook(userId: string, gutenbergId: string): Promise<ImportResult> {
  await ensureNotDuplicate('gutenberg', gutenbergId);

  let meta: GutenbergBook;
  try {
    meta = await fetchJson<GutenbergBook>(`https://gutendex.com/books/${encodeURIComponent(gutenbergId)}`);
  } catch {
    throw new ApiError(404, 'Could not find that Project Gutenberg book.', 'not_found');
  }
  if (!meta.title) throw new ApiError(404, 'Could not find that Project Gutenberg book.', 'not_found');

  const epubUrl = pickFormat(meta.formats, 'application/epub+zip');
  const pdfUrl = pickFormat(meta.formats, 'application/pdf');
  const format: 'pdf' | 'epub' = epubUrl ? 'epub' : pdfUrl ? 'pdf' : 'epub';
  const fileUrl = epubUrl ?? pdfUrl;
  if (!fileUrl || meta.copyright !== false) {
    throw new ApiError(400, 'This book cannot be downloaded from its source.', 'not_downloadable');
  }

  const { buffer } = await downloadExternalFile(fileUrl, MAX_IMPORT_BYTES);
  const bookId = crypto.randomUUID();
  const storagePath = `${userId}/${bookId}/${slugify(meta.title)}-${meta.id}.${format}`;
  await uploadToUserBucket(
    'book-files',
    storagePath,
    buffer,
    format === 'pdf' ? 'application/pdf' : 'application/epub+zip'
  );

  const coverPath = await importCover(pickFormat(meta.formats, 'image/jpeg'), userId, bookId);

  const supabase = createClient();
  const { data: book, error: bookError } = await supabase
    .from('books')
    .insert({
      user_id: userId,
      id: bookId,
      title: meta.title,
      author: meta.authors?.[0]?.name ?? null,
      description: meta.summaries?.[0] ? stripHtmlTags(meta.summaries[0]).slice(0, 5000) : null,
      cover_path: coverPath,
      source: 'gutenberg',
      source_id: String(meta.id),
      language: meta.languages?.[0] ?? 'en',
      external_links: { web_url: `https://www.gutenberg.org/ebooks/${meta.id}` },
    })
    .select('id, title')
    .single();
  if (bookError || !book) {
    throw new ApiError(500, `Could not create the book: ${bookError?.message ?? 'unknown'}`, 'insert_failed');
  }

  const { error: fileError } = await supabase.from('book_files').insert({
    book_id: bookId,
    user_id: userId,
    storage_path: storagePath,
    format,
    file_size_bytes: buffer.byteLength,
  });
  if (fileError) {
    throw new ApiError(500, `Could not register the file: ${fileError.message}`, 'insert_failed');
  }

  return { bookId, hasFile: true, title: meta.title };
}

/** Google Books / Open Library: metadata + cover + legit links, no file. */
export async function importMetadataBook(
  userId: string,
  source: 'google_books' | 'open_library',
  sourceId: string
): Promise<ImportResult> {
  await ensureNotDuplicate(source, sourceId);

  let title: string;
  let authors: string[] = [];
  let description: string | null = null;
  let coverUrl: string | null = null;
  let publishedDate: string | null = null;
  let publisher: string | null = null;
  let isbn: string | null = null;
  let language = 'en';
  let pageCount: number | null = null;
  let externalLinks: Record<string, string> = {};

  if (source === 'google_books') {
    const apiKey = process.env.GOOGLE_BOOKS_API_KEY;
    let volume: GoogleVolume;
    try {
      volume = await fetchJson<GoogleVolume>(
        `https://www.googleapis.com/books/v1/volumes/${encodeURIComponent(sourceId)}${apiKey ? `?key=${apiKey}` : ''}`
      );
    } catch {
      throw new ApiError(404, 'Could not find that Google Books volume.', 'not_found');
    }
    const info = volume.volumeInfo ?? {};
    title = info.title ?? 'Untitled';
    authors = info.authors ?? [];
    description = info.description ? stripHtmlTags(info.description).slice(0, 5000) : null;
    coverUrl = (info.imageLinks?.thumbnail ?? info.imageLinks?.smallThumbnail ?? null)?.replace(/^http:/, 'https:') ?? null;
    publishedDate = info.publishedDate ?? null;
    publisher = info.publisher ?? null;
    isbn = info.industryIdentifiers?.find((id) => id.type === 'ISBN_13')?.identifier ?? null;
    language = info.language ?? 'en';
    pageCount = info.pageCount ?? null;
    externalLinks = {
      web_url: `https://books.google.com/books?id=${volume.id}`,
      preview_url: `https://books.google.com/books?id=${volume.id}&hl=en`,
    };
  } else {
    let docs: OpenLibraryDoc[];
    try {
      const data = await fetchJson<{ docs?: OpenLibraryDoc[] }>(
        `https://openlibrary.org/search.json?q=key:/works/${encodeURIComponent(sourceId)}&fields=${OL_FIELDS}&limit=1`
      );
      docs = data.docs ?? [];
    } catch {
      throw new ApiError(404, 'Could not find that Open Library work.', 'not_found');
    }
    const doc = docs[0];
    if (!doc?.title) throw new ApiError(404, 'Could not find that Open Library work.', 'not_found');
    title = doc.title;
    authors = doc.author_name?.slice(0, 4) ?? [];
    coverUrl = doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : null;
    publishedDate = doc.first_publish_year ? String(doc.first_publish_year) : null;
    publisher = doc.publisher?.[0] ?? null;
    isbn = doc.isbn?.find((code) => code.length === 13) ?? null;
    language = doc.language?.[0] ?? 'en';
    pageCount = doc.number_of_pages_median ?? null;
    externalLinks = { web_url: `https://openlibrary.org/works/${doc.key.replace('/works/', '')}` };
    if (doc.ebook_access === 'borrowable') {
      externalLinks.borrow_url = `https://openlibrary.org/works/${doc.key.replace('/works/', '')}`;
    }
  }

  const bookId = crypto.randomUUID();
  const coverPath = await importCover(coverUrl, userId, bookId);

  const supabase = createClient();
  const { data: book, error } = await supabase
    .from('books')
    .insert({
      user_id: userId,
      id: bookId,
      title,
      author: authors[0] ?? null,
      description,
      cover_path: coverPath,
      source,
      source_id: sourceId,
      isbn,
      publisher,
      published_date: publishedDate,
      language,
      page_count: pageCount,
      external_links: externalLinks,
    })
    .select('id, title')
    .single();
  if (error || !book) {
    if (error?.code === '23505') {
      throw new ApiError(409, 'This book is already in your library.', 'duplicate_book');
    }
    throw new ApiError(500, `Could not create the book: ${error?.message ?? 'unknown'}`, 'insert_failed');
  }

  return { bookId, hasFile: false, title };
}

export async function importDiscoveryBook(
  userId: string,
  source: DiscoverySource,
  sourceId: string
): Promise<ImportResult> {
  switch (source) {
    case 'gutenberg':
      return importGutenbergBook(userId, sourceId);
    case 'google_books':
      return importMetadataBook(userId, 'google_books', sourceId);
    case 'open_library':
      return importMetadataBook(userId, 'open_library', sourceId);
  }
}
