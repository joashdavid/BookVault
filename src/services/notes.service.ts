import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import type { BookNote } from '@/types';

export interface NoteWithBook extends BookNote {
  book: { id: string; title: string; cover_path: string | null } | null;
}

export interface CreateNoteInput {
  bookId: string;
  content: string;
  pageNumber?: number | null;
  cfi?: string | null;
  locationLabel?: string | null;
  highlightText?: string | null;
  color: BookNote['color'];
}

export interface UpdateNoteInput {
  content?: string;
  color?: BookNote['color'];
}

export async function listBookNotes(bookId: string): Promise<BookNote[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('book_notes')
    .select('*')
    .eq('book_id', bookId)
    .order('created_at', { ascending: true });
  if (error) throw new ApiError(500, 'Could not load notes.', 'query_failed');
  return data ?? [];
}

export async function listAllNotes(q?: string): Promise<NoteWithBook[]> {
  const supabase = createClient();
  let query = supabase
    .from('book_notes')
    .select('*, books(id, title, cover_path)')
    .order('created_at', { ascending: false })
    .limit(500);
  const term = q?.replace(/[,()%]/g, ' ').trim();
  if (term) {
    query = query.or(`content.ilike.%${term}%,highlight_text.ilike.%${term}%`);
  }
  const { data, error } = await query;
  if (error) throw new ApiError(500, 'Could not load notes.', 'query_failed');
  return (data ?? []).map((row) => ({ ...row, book: row.books ?? null }));
}

export async function createNote(userId: string, input: CreateNoteInput): Promise<BookNote> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('book_notes')
    .insert({
      user_id: userId,
      book_id: input.bookId,
      content: input.content,
      page_number: input.pageNumber ?? null,
      cfi: input.cfi ?? null,
      location_label: input.locationLabel ?? null,
      highlight_text: input.highlightText ?? null,
      color: input.color,
    })
    .select('*')
    .single();
  if (error) {
    if (error.message.includes('foreign key')) {
      throw new ApiError(404, 'Book not found.', 'not_found');
    }
    throw new ApiError(500, `Could not save the note: ${error.message}`, 'insert_failed');
  }
  return data;
}

export async function updateNote(userId: string, noteId: string, patch: UpdateNoteInput): Promise<BookNote> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('book_notes')
    .update(patch)
    .eq('id', noteId)
    .select('*')
    .maybeSingle();
  if (error) throw new ApiError(500, `Could not update the note: ${error.message}`, 'update_failed');
  if (!data) throw new ApiError(404, 'Note not found.', 'not_found');
  return data;
}

export async function deleteNote(userId: string, noteId: string): Promise<void> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('book_notes')
    .delete()
    .eq('id', noteId)
    .select('id');
  if (error) throw new ApiError(500, `Could not delete the note: ${error.message}`, 'delete_failed');
  if (!data || data.length === 0) throw new ApiError(404, 'Note not found.', 'not_found');
}
