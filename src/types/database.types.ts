/**
 * Database row types mirroring supabase/migrations/20250101000000_init.sql.
 * Used to type every Supabase client in the app (see lib/supabase/*).
 * `Insert` / `Update` are partials: server defaults (ids, timestamps, RLS
 * user_id) are filled in by Postgres or by the service layer.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type ReadingStatus = 'not_started' | 'reading' | 'completed';
export type BookFormat = 'pdf' | 'epub';
export type BookSource = 'upload' | 'manual' | 'google_books' | 'open_library' | 'gutenberg';
export type IngestionStatus = 'pending' | 'processing' | 'completed' | 'failed';
export type BookmarkColor = 'amber' | 'indigo' | 'emerald' | 'rose';
export type NoteColor = 'yellow' | 'green' | 'blue' | 'pink';

export type ProfileRow = {
  id: string;
  display_name: string | null;
  avatar_url: string | null;
  daily_reading_goal_minutes: number;
  auto_ingest: boolean;
  reading_mode: 'single' | 'continuous';
  created_at: string;
  updated_at: string;
};

export type BookRow = {
  id: string;
  user_id: string;
  title: string;
  author: string | null;
  description: string | null;
  category: string | null;
  isbn: string | null;
  publisher: string | null;
  published_date: string | null;
  language: string;
  page_count: number | null;
  cover_path: string | null;
  source: BookSource;
  source_id: string | null;
  external_links: Json;
  created_at: string;
  updated_at: string;
};

export type BookFileRow = {
  id: string;
  book_id: string;
  user_id: string;
  storage_path: string;
  format: BookFormat;
  file_size_bytes: number | null;
  page_count: number | null;
  word_count: number | null;
  created_at: string;
};

export type CollectionRow = {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  is_favorite: boolean;
  created_at: string;
  updated_at: string;
};

export type CollectionBookRow = {
  collection_id: string;
  book_id: string;
  user_id: string;
  added_at: string;
};

export type ReadingProgressRow = {
  id: string;
  user_id: string;
  book_id: string;
  book_file_id: string | null;
  status: ReadingStatus;
  position: Json;
  progress_percent: number;
  total_reading_seconds: number;
  last_read_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ReadingSessionRow = {
  id: string;
  user_id: string;
  book_id: string;
  seconds: number;
  started_at: string;
  ended_at: string;
  created_at: string;
};

export type BookmarkRow = {
  id: string;
  user_id: string;
  book_id: string;
  page_number: number | null;
  cfi: string | null;
  chapter_title: string | null;
  label: string;
  color: BookmarkColor;
  created_at: string;
};

export type BookNoteRow = {
  id: string;
  user_id: string;
  book_id: string;
  page_number: number | null;
  cfi: string | null;
  location_label: string | null;
  content: string;
  highlight_text: string | null;
  color: NoteColor;
  created_at: string;
  updated_at: string;
};

export type IngestionJobRow = {
  id: string;
  user_id: string;
  book_id: string;
  status: IngestionStatus;
  progress: number;
  error: string | null;
  chunks_created: number | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
};

export type BookChunkRow = {
  id: string;
  user_id: string;
  book_id: string;
  book_file_id: string | null;
  chunk_index: number;
  content: string;
  token_count: number | null;
  page_number: number | null;
  chapter_index: number | null;
  chapter_title: string | null;
  embedding: string | number[] | null;
  embedding_model: string | null;
  created_at: string;
};

export type AiConversationRow = {
  id: string;
  user_id: string;
  title: string;
  book_id: string | null;
  created_at: string;
  updated_at: string;
};

export type AiMessageRow = {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  citations: Json;
  created_at: string;
};

export type Database = {
  public: {
    Tables: {
      ai_conversations: {
        Row: AiConversationRow;
        Insert: Partial<AiConversationRow>;
        Update: Partial<AiConversationRow>;
        Relationships: [
          {
            foreignKeyName: 'ai_conversations_book_id_fkey';
            columns: ['book_id'];
            referencedRelation: 'books';
            referencedColumns: ['id'];
          }
        ];
      };
      ai_messages: {
        Row: AiMessageRow;
        Insert: Partial<AiMessageRow>;
        Update: Partial<AiMessageRow>;
        Relationships: [
          {
            foreignKeyName: 'ai_messages_conversation_id_fkey';
            columns: ['conversation_id'];
            referencedRelation: 'ai_conversations';
            referencedColumns: ['id'];
          }
        ];
      };
      profiles: {
        Row: ProfileRow;
        Insert: Partial<ProfileRow>;
        Update: Partial<ProfileRow>;
        Relationships: [];
      };
      books: {
        Row: BookRow;
        Insert: Partial<BookRow>;
        Update: Partial<BookRow>;
        Relationships: [];
      };
      book_files: {
        Row: BookFileRow;
        Insert: Partial<BookFileRow>;
        Update: Partial<BookFileRow>;
        Relationships: [
                {
                  foreignKeyName: 'book_files_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                }
              ];
      };
      collections: {
        Row: CollectionRow;
        Insert: Partial<CollectionRow>;
        Update: Partial<CollectionRow>;
        Relationships: [];
      };
      collection_books: {
        Row: CollectionBookRow;
        Insert: Partial<CollectionBookRow>;
        Update: Partial<CollectionBookRow>;
        Relationships: [
                {
                  foreignKeyName: 'collection_books_collection_id_fkey';
                  columns: ['collection_id'];
                  referencedRelation: 'collections';
                  referencedColumns: ['id'];
                },
                {
                  foreignKeyName: 'collection_books_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                }
              ];
      };
      reading_progress: {
        Row: ReadingProgressRow;
        Insert: Partial<ReadingProgressRow>;
        Update: Partial<ReadingProgressRow>;
        Relationships: [
                {
                  foreignKeyName: 'reading_progress_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                }
              ];
      };
      reading_sessions: {
        Row: ReadingSessionRow;
        Insert: Partial<ReadingSessionRow>;
        Update: Partial<ReadingSessionRow>;
        Relationships: [
                {
                  foreignKeyName: 'reading_sessions_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                }
              ];
      };
      bookmarks: {
        Row: BookmarkRow;
        Insert: Partial<BookmarkRow>;
        Update: Partial<BookmarkRow>;
        Relationships: [
                {
                  foreignKeyName: 'bookmarks_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                }
              ];
      };
      book_notes: {
        Row: BookNoteRow;
        Insert: Partial<BookNoteRow>;
        Update: Partial<BookNoteRow>;
        Relationships: [
                {
                  foreignKeyName: 'book_notes_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                }
              ];
      };
      ingestion_jobs: {
        Row: IngestionJobRow;
        Insert: Partial<IngestionJobRow>;
        Update: Partial<IngestionJobRow>;
        Relationships: [
                {
                  foreignKeyName: 'ingestion_jobs_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                }
              ];
      };
      book_chunks: {
        Row: BookChunkRow;
        Insert: Partial<BookChunkRow>;
        Update: Partial<BookChunkRow>;
        Relationships: [
                {
                  foreignKeyName: 'book_chunks_book_id_fkey';
                  columns: ['book_id'];
                  referencedRelation: 'books';
                  referencedColumns: ['id'];
                },
                {
                  foreignKeyName: 'book_chunks_book_file_id_fkey';
                  columns: ['book_file_id'];
                  referencedRelation: 'book_files';
                  referencedColumns: ['id'];
                }
              ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      upsert_reading_progress: {
        Args: {
          p_book_id: string;
          p_position: Json;
          p_progress_percent?: number | null;
          p_seconds_delta?: number | null;
          p_book_file_id?: string | null;
          p_status?: ReadingStatus | null;
        };
        Returns: undefined;
      };
      match_book_chunks: {
        Args: {
          p_query_embedding: number[];
          p_book_id?: string | null;
          p_match_count?: number;
          p_embedding_model?: string | null;
        };
        Returns: {
          id: string;
          book_id: string;
          content: string;
          page_number: number | null;
          chapter_index: number | null;
          chapter_title: string | null;
          similarity: number;
        }[];
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
