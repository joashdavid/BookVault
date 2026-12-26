import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import type { Bookmark } from '@/types';

export interface BookmarkWithBook extends Bookmark {
  book: { id: string; title: string; cover_path: string | null } | null;
}

export interface CreateBookmarkInput {
  bookId: string;
  pageNumber?: number | null;
  cfi?: string | null;
  chapterTitle?: string | null;
  label: string;
  color: Bookmark['color'];
}

export async function listBookBookmarks(bookId: string): Promise<Bookmark[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('bookmarks')
    .select('*')
    .eq('book_id', bookId)
    .order('created_at', { ascending: true });
  if (error) throw new ApiError(500, 'Could not load bookmarks.', 'query_failed');
  return data ?? [];
}

export async function listAllBookmarks(q?: string): Promise<BookmarkWithBook[]> {
  const supabase = createClient();
  let query = supabase
    .from('bookmarks')
    .select('*, books(id, title, cover_path)')
    .order('created_at', { ascending: false })
    .limit(500);
  const term = q?.replace(/[,()%]/g, ' ').trim();
  if (term) {
    query = query.or(`label.ilike.%${term}%,chapter_title.ilike.%${term}%`);
  }
  const { data, error } = await query;
  if (error) throw new ApiError(500, 'Could not load bookmarks.', 'query_failed');
  return (data ?? []).map((row) => ({ ...row, book: row.books ?? null }));
}

export async function createBookmark(userId: string, input: CreateBookmarkInput): Promise<Bookmark> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('bookmarks')
    .insert({
      user_id: userId,
      book_id: input.bookId,
      page_number: input.pageNumber ?? null,
      cfi: input.cfi ?? null,
      chapter_title: input.chapterTitle ?? null,
      label: input.label,
      color: input.color,
    })
    .select('*')
    .single();
  if (error) {
    if (error.message.includes('foreign key')) {
      throw new ApiError(404, 'Book not found.', 'not_found');
    }
    throw new ApiError(500, `Could not save the bookmark: ${error.message}`, 'insert_failed');
  }
  return data;
}

export async function deleteBookmark(userId: string, bookmarkId: string): Promise<void> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('bookmarks')
    .delete()
    .eq('id', bookmarkId)
    .select('id');
  if (error) throw new ApiError(500, `Could not delete the bookmark: ${error.message}`, 'delete_failed');
  if (!data || data.length === 0) throw new ApiError(404, 'Bookmark not found.', 'not_found');
}
