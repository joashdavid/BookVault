import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import type { Collection, CollectionRow } from '@/types';

export interface CollectionWithBooks extends Collection {
  book_count: number;
  sample_books: { id: string; title: string; cover_path: string | null }[];
}

export interface CreateCollectionInput {
  name: string;
  description?: string | null;
  isFavorite?: boolean;
}

export async function listCollections(): Promise<CollectionWithBooks[]> {
  const supabase = createClient();

  const [collectionsResult, joinsResult] = await Promise.all([
    supabase
      .from('collections')
      .select('*')
      .order('is_favorite', { ascending: false })
      .order('name', { ascending: true }),
    supabase
      .from('collection_books')
      .select('collection_id, book_id, added_at, books(id, title, cover_path)'),
  ]);

  if (collectionsResult.error) {
    throw new ApiError(500, 'Could not load collections.', 'query_failed');
  }

  const byCollection = new Map<string, { id: string; title: string; cover_path: string | null }[]>();
  for (const join of joinsResult.data ?? []) {
    const list = byCollection.get(join.collection_id) ?? [];
    if (join.books) list.push(join.books);
    byCollection.set(join.collection_id, list);
  }

  return (collectionsResult.data ?? []).map((collection) => {
    const books = byCollection.get(collection.id) ?? [];
    return {
      ...collection,
      book_count: books.length,
      sample_books: books.slice(0, 5),
    };
  });
}

export async function createCollection(
  userId: string,
  input: CreateCollectionInput
): Promise<Collection> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('collections')
    .insert({
      user_id: userId,
      name: input.name,
      description: input.description ?? null,
      is_favorite: input.isFavorite ?? false,
    })
    .select('*')
    .single();
  if (error) {
    if (error.message.includes('duplicate key') || error.code === '23505') {
      throw new ApiError(409, 'You already have a collection with that name.', 'duplicate_name');
    }
    throw new ApiError(500, `Could not create the collection: ${error.message}`, 'insert_failed');
  }
  return data;
}

export async function updateCollection(
  collectionId: string,
  patch: { name?: string; description?: string | null; isFavorite?: boolean }
): Promise<Collection> {
  const supabase = createClient();
  const update: Partial<CollectionRow> = {};
  if (patch.name !== undefined) update.name = patch.name;
  if (patch.description !== undefined) update.description = patch.description;
  if (patch.isFavorite !== undefined) update.is_favorite = patch.isFavorite;

  const { data, error } = await supabase
    .from('collections')
    .update(update)
    .eq('id', collectionId)
    .select('*')
    .maybeSingle();
  if (error) {
    if (error.code === '23505') {
      throw new ApiError(409, 'You already have a collection with that name.', 'duplicate_name');
    }
    throw new ApiError(500, `Could not update the collection: ${error.message}`, 'update_failed');
  }
  if (!data) throw new ApiError(404, 'Collection not found.', 'not_found');
  return data;
}

export async function deleteCollection(collectionId: string): Promise<void> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('collections')
    .delete()
    .eq('id', collectionId)
    .select('id');
  if (error) throw new ApiError(500, `Could not delete the collection: ${error.message}`, 'delete_failed');
  if (!data || data.length === 0) throw new ApiError(404, 'Collection not found.', 'not_found');
}

/** Books can live in many collections; duplicates are ignored silently. */
export async function setCollectionBooks(
  userId: string,
  collectionId: string,
  addBookIds: string[],
  removeBookIds: string[]
): Promise<{ added: number; removed: number }> {
  const supabase = createClient();

  const { data: collection } = await supabase
    .from('collections')
    .select('id')
    .eq('id', collectionId)
    .maybeSingle();
  if (!collection) throw new ApiError(404, 'Collection not found.', 'not_found');

  if (addBookIds.length > 0) {
    const rows = addBookIds.map((bookId) => ({
      collection_id: collectionId,
      book_id: bookId,
      user_id: userId,
    }));
    const { error } = await supabase
      .from('collection_books')
      .upsert(rows, { onConflict: 'collection_id,book_id', ignoreDuplicates: true });
    if (error) {
      if (error.message.includes('foreign key')) {
        throw new ApiError(404, 'One or more books were not found.', 'not_found');
      }
      throw new ApiError(500, `Could not add books: ${error.message}`, 'insert_failed');
    }
  }

  if (removeBookIds.length > 0) {
    const { error } = await supabase
      .from('collection_books')
      .delete()
      .eq('collection_id', collectionId)
      .in('book_id', removeBookIds);
    if (error) {
      throw new ApiError(500, `Could not remove books: ${error.message}`, 'delete_failed');
    }
  }

  return { added: addBookIds.length, removed: removeBookIds.length };
}

export async function listCollectionBookIds(collectionId: string): Promise<string[]> {
  const supabase = createClient();
  const { data } = await supabase
    .from('collection_books')
    .select('book_id')
    .eq('collection_id', collectionId);
  return (data ?? []).map((row) => row.book_id);
}
