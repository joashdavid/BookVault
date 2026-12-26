import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import type { AiConversationRow, AiMessageRow, Citation, Json } from '@/types';

/**
 * Persistent AI chat history — conversations and messages are always scoped
 * by user_id, and RLS provides a second layer of defence. Every function
 * filters by the authenticated user explicitly.
 */

export type Conversation = AiConversationRow;
export type ConversationMessage = AiMessageRow;

export interface ConversationListItem extends Conversation {
  book_title: string | null;
  last_message: string | null;
}

export interface ConversationWithMessages extends Conversation {
  messages: ConversationMessage[];
}

/** Parses the stored citations JSONB defensively (rows written by us only). */
export function parseCitations(value: Json): Citation[] {
  return Array.isArray(value) ? (value as unknown as Citation[]) : [];
}

export async function listConversations(userId: string, search?: string): Promise<ConversationListItem[]> {
  const supabase = createClient();
  const term = search?.trim();
  const base = () =>
    supabase
      .from('ai_conversations')
      .select('*, books(title), ai_messages(content)')
      .eq('user_id', userId)
      .order('updated_at', { ascending: false })
      .order('created_at', { ascending: false, referencedTable: 'ai_messages' })
      .limit(50);

  let data: Record<string, unknown>[] | null;
  let error: { message: string } | null = null;

  if (term && term.length >= 2) {
    // Search titles OR any message content (two targeted queries, merged).
    const escaped = term.replace(/[%_,()]/g, ' ').trim();
    const [titleMatch, contentMatch] = await Promise.all([
      base().ilike('title', `%${escaped}%`),
      base()
        .select('*, books(title), ai_messages!inner(content)')
        .ilike('ai_messages.content', `%${escaped}%`),
    ]);
    error = (titleMatch.error as { message: string } | null) ?? (contentMatch.error as { message: string } | null);
    const merged = new Map<string, Record<string, unknown>>();
    for (const row of (titleMatch.data ?? []) as Record<string, unknown>[]) merged.set(row.id as string, row);
    for (const row of (contentMatch.data ?? []) as Record<string, unknown>[]) {
      if (!merged.has(row.id as string)) merged.set(row.id as string, row);
    }
    data = [...merged.values()].sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  } else {
    const result = await base();
    data = (result.data ?? []) as Record<string, unknown>[];
    error = result.error as { message: string } | null;
  }

  if (error) {
    console.error('[conversations] list failed:', error);
    throw new ApiError(500, 'Could not load your conversations.', 'query_failed');
  }

  return (data ?? []).map((row) => {
    const messages = (row.ai_messages ?? []) as { content: string }[];
    const books = row.books as { title: string } | { title: string }[] | null;
    const book = Array.isArray(books) ? books[0] : books;
    return {
      id: row.id as string,
      user_id: row.user_id as string,
      title: row.title as string,
      book_id: (row.book_id as string | null) ?? null,
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
      book_title: book?.title ?? null,
      last_message: messages[0]?.content?.slice(0, 140) ?? null,
    };
  });
}

export async function createConversation(
  userId: string,
  bookId: string | null,
  title = 'New conversation'
): Promise<Conversation> {
  const supabase = createClient();

  if (bookId) {
    const { data: book } = await supabase.from('books').select('id').eq('id', bookId).maybeSingle();
    if (!book) throw new ApiError(404, 'Book not found.', 'not_found');
  }

  const { data, error } = await supabase
    .from('ai_conversations')
    .insert({ user_id: userId, book_id: bookId, title })
    .select('*')
    .single();
  if (error || !data) {
    console.error('[conversations] create failed:', error);
    throw new ApiError(500, 'Could not start a conversation.', 'insert_failed');
  }
  return data;
}

export async function getConversationWithMessages(
  userId: string,
  conversationId: string
): Promise<ConversationWithMessages> {
  const supabase = createClient();
  const { data: conversation } = await supabase
    .from('ai_conversations')
    .select('*')
    .eq('id', conversationId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!conversation) throw new ApiError(404, 'Conversation not found.', 'not_found');

  const { data: messages, error } = await supabase
    .from('ai_messages')
    .select('*')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[conversations] messages load failed:', error);
    throw new ApiError(500, 'Could not load the conversation.', 'query_failed');
  }
  return { ...conversation, messages: messages ?? [] };
}

export async function renameConversation(
  userId: string,
  conversationId: string,
  title: string
): Promise<Conversation> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('ai_conversations')
    .update({ title })
    .eq('id', conversationId)
    .eq('user_id', userId)
    .select('*')
    .maybeSingle();
  if (error) {
    console.error('[conversations] rename failed:', error);
    throw new ApiError(500, 'Could not rename the conversation.', 'update_failed');
  }
  if (!data) throw new ApiError(404, 'Conversation not found.', 'not_found');
  return data;
}

export async function deleteConversation(userId: string, conversationId: string): Promise<void> {
  const supabase = createClient();
  const { error, count } = await supabase
    .from('ai_conversations')
    .delete({ count: 'exact' })
    .eq('id', conversationId)
    .eq('user_id', userId);
  if (error) {
    console.error('[conversations] delete failed:', error);
    throw new ApiError(500, 'Could not delete the conversation.', 'delete_failed');
  }
  if ((count ?? 0) === 0) throw new ApiError(404, 'Conversation not found.', 'not_found');
}

export async function appendMessage(
  userId: string,
  conversationId: string,
  role: 'user' | 'assistant',
  content: string,
  citations: Citation[] = []
): Promise<ConversationMessage> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from('ai_messages')
    .insert({
      conversation_id: conversationId,
      user_id: userId,
      role,
      content,
      citations: citations as unknown as Json,
    })
    .select('*')
    .single();
  if (error || !data) {
    console.error('[conversations] message append failed:', error);
    throw new ApiError(500, 'Could not save the conversation message.', 'insert_failed');
  }
  return data;
}
