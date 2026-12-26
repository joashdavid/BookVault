import { z } from 'zod';

export const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB
export const ALLOWED_BOOK_MIME = ['application/pdf', 'application/epub+zip'] as const;

export const bookFormatSchema = z.enum(['pdf', 'epub']);

export const bookCreateSchema = z.object({
  /** Client generates the UUID before uploading to storage. */
  bookId: z.string().uuid('bookId must be a UUID'),
  storagePath: z
    .string()
    .min(1)
    .max(1024)
    .regex(/^[0-9a-fA-F-]{36}\/[0-9a-fA-F-]{36}\/[^/]+$/, 'storagePath must be "<userId>/<bookId>/<filename>"'),
  fileName: z.string().min(1).max(255),
  fileSizeBytes: z.number().int().positive().max(MAX_FILE_SIZE_BYTES),
  mimeType: z.enum(['application/pdf', 'application/epub+zip', 'application/octet-stream']),
  coverPath: z.string().max(1024).optional(),
  title: z.string().trim().min(1).max(500).optional(),
  author: z.string().trim().max(300).optional(),
  category: z.string().trim().max(120).optional(),
  description: z.string().trim().max(5000).optional(),
});

export const bookUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(500),
    author: z.string().trim().max(300).nullable(),
    description: z.string().max(5000).nullable(),
    category: z.string().trim().max(120).nullable(),
    isbn: z.string().trim().max(32).nullable(),
    publisher: z.string().trim().max(200).nullable(),
    publishedDate: z.string().trim().max(60).nullable(),
    language: z.string().trim().max(16),
    pageCount: z.number().int().positive().max(20000).nullable(),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });

export const bookListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  author: z.string().trim().max(200).optional(),
  genre: z.string().trim().max(120).optional(),
  format: bookFormatSchema.optional(),
  status: z.enum(['not_started', 'reading', 'completed']).optional(),
  sort: z.enum(['recent', 'title', 'author']).default('recent'),
  limit: z.coerce.number().int().min(10).max(200).default(60),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
});

export const readingProgressSchema = z.object({
  bookId: z.string().uuid(),
  position: z.record(z.unknown()).optional(),
  progressPercent: z.number().min(0).max(100).nullable().optional(),
  secondsDelta: z.number().int().min(0).max(3600).optional(),
  bookFileId: z.string().uuid().nullable().optional(),
  status: z.enum(['not_started', 'reading', 'completed']).nullable().optional(),
});

export const bookmarkCreateSchema = z.object({
  bookId: z.string().uuid(),
  pageNumber: z.number().int().positive().max(20000).nullable().optional(),
  cfi: z.string().max(500).nullable().optional(),
  chapterTitle: z.string().max(300).nullable().optional(),
  label: z.string().trim().min(1).max(200).default('Bookmark'),
  color: z.enum(['amber', 'indigo', 'emerald', 'rose']).default('amber'),
});

export const noteCreateSchema = z.object({
  bookId: z.string().uuid(),
  content: z.string().trim().min(1).max(10000),
  pageNumber: z.number().int().positive().max(20000).nullable().optional(),
  cfi: z.string().max(500).nullable().optional(),
  locationLabel: z.string().max(300).nullable().optional(),
  highlightText: z.string().max(2000).nullable().optional(),
  color: z.enum(['yellow', 'green', 'blue', 'pink']).default('yellow'),
});

export const noteUpdateSchema = noteCreateSchema
  .partial()
  .omit({ bookId: true })
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });

export const collectionCreateSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
  isFavorite: z.boolean().optional(),
});

export const collectionUpdateSchema = collectionCreateSchema.partial();

export const collectionBooksSchema = z.object({
  addBookIds: z.array(z.string().uuid()).max(200).optional(),
  removeBookIds: z.array(z.string().uuid()).max(200).optional(),
});

export const aiChatSchema = z.object({
  question: z.string().trim().min(1).max(2000),
  bookId: z.string().uuid().nullable().optional(),
  matchCount: z.number().int().min(1).max(20).optional(),
  // When present, the exchange is persisted to this conversation (chat
  // history). Absent → ephemeral answer (reader's quick-ask panel).
  conversationId: z.string().uuid().nullable().optional(),
  // Stream the answer as server-sent events (assistant page).
  stream: z.boolean().optional(),
});

export const conversationCreateSchema = z.object({
  bookId: z.string().uuid().optional(),
  title: z.string().trim().min(1).max(120).optional(),
});

export const aiActionSchema = z.object({
  action: z.enum(['book_summary', 'chapter_summary', 'quiz', 'study_notes', 'key_lessons', 'explain']),
  bookId: z.string().uuid(),
  chapterIndex: z.number().int().min(0).optional(),
  chapterTitle: z.string().max(300).optional(),
  selection: z.string().max(6000).optional(),
  // When present, the action (prompt + answer + citations) is persisted to
  // this conversation; undefined keeps it ephemeral (reader quick-ask panel).
  conversationId: z.string().uuid().nullable().optional(),
});

export const conversationUpdateSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });

export const aiIngestSchema = z.object({
  bookId: z.string().uuid(),
});

export const discoverQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  source: z.enum(['all', 'google_books', 'open_library', 'gutenberg']).default('all'),
});

export const discoverImportSchema = z.object({
  source: z.enum(['google_books', 'open_library', 'gutenberg']),
  sourceId: z.string().trim().min(1).max(200),
});

export const profileUpdateSchema = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    dailyReadingGoalMinutes: z.number().int().min(0).max(1440),
    autoIngest: z.boolean(),
    readingMode: z.enum(['single', 'continuous']),
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });
