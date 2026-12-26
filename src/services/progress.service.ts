import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import type { BookFormat, BookListItem, BookPosition, Json, ReadingProgress } from '@/types';

export interface SaveProgressInput {
  bookId: string;
  position?: BookPosition;
  progressPercent?: number | null;
  secondsDelta?: number;
  bookFileId?: string | null;
  status?: ReadingProgress['status'] | null;
}

export interface ReadingBook extends BookListItem {
  position: BookPosition | null;
  total_reading_seconds: number;
}

/** Atomic upsert via the upsert_reading_progress RPC (also logs sessions). */
export async function saveReadingProgress(userId: string, input: SaveProgressInput): Promise<void> {
  const supabase = createClient();
  const { error } = await supabase.rpc('upsert_reading_progress', {
    p_book_id: input.bookId,
    p_position: (input.position ?? {}) as Json,
    p_progress_percent: input.progressPercent ?? null,
    p_seconds_delta: input.secondsDelta ?? 0,
    p_book_file_id: input.bookFileId ?? null,
    p_status: input.status ?? null,
  });
  if (error) {
    if (error.message.includes('AUTH_REQUIRED')) {
      throw new ApiError(401, 'You must be signed in to do that.', 'unauthenticated');
    }
    if (error.message.includes('foreign key') || error.message.includes('violates')) {
      throw new ApiError(404, 'Book not found.', 'not_found');
    }
    throw new ApiError(500, `Could not save reading progress: ${error.message}`, 'progress_failed');
  }
}

export async function getProgress(bookId: string): Promise<ReadingProgress | null> {
  const supabase = createClient();
  const { data } = await supabase
    .from('reading_progress')
    .select('*')
    .eq('book_id', bookId)
    .maybeSingle();
  return data ?? null;
}

export async function listCurrentlyReading(limit = 12): Promise<ReadingBook[]> {
  const supabase = createClient();

  const { data, error } = await supabase
    .from('books')
    .select(
      'id, title, author, category, cover_path, source, page_count, created_at, book_files(id, format, file_size_bytes), reading_progress!inner(status, progress_percent, position, total_reading_seconds, last_read_at, book_file_id)'
    )
    .eq('reading_progress.status', 'reading')
    .order('last_read_at', { ascending: false, referencedTable: 'reading_progress' })
    .limit(limit);
  if (error) {
    throw new ApiError(500, `Could not load reading list: ${error.message}`, 'query_failed');
  }

  return (data ?? []).map((book) => {
    const progress = Array.isArray(book.reading_progress)
      ? book.reading_progress[0]
      : book.reading_progress;
    const files = (book.book_files ?? []) as { format: BookFormat; file_size_bytes: number | null }[];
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
      position: (progress?.position ?? null) as unknown as BookPosition | null,
      total_reading_seconds: progress?.total_reading_seconds ?? 0,
    };
  });
}
