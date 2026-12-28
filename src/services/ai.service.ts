/**
 * AI reading companion — RAG orchestration.
 *
 * Pipeline: extract → chunk → embed (jina-embeddings-v5-text-nano, 768d) → store in
 * pgvector → retrieve relevant passages → answer with citations. All writes
 * happen with the service-role client ONLY after the caller verified book
 * ownership through the user-scoped client (RLS).
 */
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { ApiError } from '@/lib/api';
import { isOpenAiConfigured, getOpenAiClient, CHAT_MODEL, CHAT_MAX_TOKENS, throwIfModelMissing, buildChatParams, extractAssistantText, requireVisibleAnswer } from '@/lib/ai/openai';
import { isJinaConfigured, JINA_EMBEDDING_MODEL, getEmbeddingDimensions } from '@/lib/ai/jina';
import { embedTexts } from '@/lib/ai/embeddings';
import { withRetry } from '@/lib/ai/retry';
import {
  assertExtractedText,
  assertEmbeddingsReady,
  sanitizedJobError,
  toIngestStageError,
  type IngestStage,
} from '@/lib/ai/ingest-validation';
import { chunkPdfPages, chunkEpubChapters, type BookChunk } from '@/lib/ai/chunking';
import { retrieveRelevantChunks } from '@/lib/ai/rag';
import { isSmallTalk } from '@/lib/ai/intent';
import { buildRagMessages, AI_TONE_HINT, SMALL_TALK_RULES } from '@/lib/ai/prompts';
import {
  createConversation,
  getConversationWithMessages,
  renameConversation,
  appendMessage,
  type ConversationWithMessages,
} from '@/services/conversations.service';
import { extractPdf } from '@/lib/books/pdf-text';
import { extractEpub } from '@/lib/books/epub-text';
import { validateFileContent } from '@/lib/books/formats';
import type { AiAnswer, Citation, RetrievedChunk } from '@/types';

const MAX_INGEST_PAGES = 800;
const MAX_INGEST_CHARS = 1_500_000;
const CHUNK_INSERT_BATCH = 25;

/**
 * PostgreSQL text/varchar columns cannot contain the NUL character (U+0000).
 * PDFs and EPUBs can contain it in extracted text, so remove it before
 * embedding and before sending content to Supabase.
 */
function sanitizeExtractedChunkText(value: string): string {
  return value.replace(/\u0000/g, '');
}

/** RAG needs BOTH providers: Jina embeddings + NVIDIA chat completion. */
export function isAiReady(): boolean {
  return isJinaConfigured() && isOpenAiConfigured();
}

export function getAiStatus(): { aiConfigured: boolean; chatModel: string | null } {
  return { aiConfigured: isAiReady(), chatModel: isOpenAiConfigured() ? CHAT_MODEL : null };
}

function citationLabel(chunk: RetrievedChunk | { book_title: string; page_number: number | null; chapter_title: string | null }): string {
  if (chunk.page_number != null) return `${chunk.book_title} — p. ${chunk.page_number}`;
  if (chunk.chapter_title) return `${chunk.book_title} — ${chunk.chapter_title}`;
  return chunk.book_title;
}

function toCitations(chunks: RetrievedChunk[]): Citation[] {
  return chunks.map((chunk, index) => ({
    index: index + 1,
    book_id: chunk.book_id,
    book_title: chunk.book_title,
    page_number: chunk.page_number,
    chapter_title: chunk.chapter_title,
    snippet: chunk.content.slice(0, 220),
    similarity: chunk.similarity,
  }));
}

function citedIndexes(answer: string): Set<number> {
  const cited = new Set<number>();
  for (const match of answer.matchAll(/\[(\d{1,2})\]/g)) {
    const index = Number(match[1]);
    if (Number.isFinite(index)) cited.add(index);
  }
  return cited;
}

function stratifiedSample<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items;
  const step = items.length / limit;
  const sampled: T[] = [];
  for (let i = 0; i < limit; i += 1) {
    sampled.push(items[Math.floor(i * step)]);
  }
  return sampled;
}

async function requireOwnedBook(bookId: string): Promise<{ id: string; title: string }> {
  const supabase = createClient();
  const { data } = await supabase
    .from('books')
    .select('id, title')
    .eq('id', bookId)
    .maybeSingle();
  if (!data) throw new ApiError(404, 'Book not found.', 'not_found');
  return data;
}

async function chatCompletion(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  maxTokens: number = CHAT_MAX_TOKENS
): Promise<string> {
  const openai = getOpenAiClient();
  let completion;
  try {
    completion = await withRetry(
      () =>
        openai.chat.completions.create(
          buildChatParams([...messages, { role: 'system', content: AI_TONE_HINT }], maxTokens) as never
        ),
      { label: 'nvidia chat completion' }
    );
  } catch (error) {
    throwIfModelMissing(error, CHAT_MODEL);
    throw error;
  }
  // Validates finish_reason/usage and rejects empty answers with diagnostics.
  return extractAssistantText(completion).text;
}

// ── Ingestion pipeline ───────────────────────────────────────────────────────

const PHASE_PROGRESS: Record<string, number> = {
  downloading: 15,
  extracting: 35,
  chunking: 50,
  embedding: 75,
  saving: 90,
  completed: 100,
};

async function setJobProgress(
  jobId: string,
  status: 'processing' | 'completed' | 'failed',
  progress: number,
  extra: { error?: string; chunksCreated?: number } = {}
): Promise<void> {
  const admin = createAdminClient();
  await admin
    .from('ingestion_jobs')
    .update({
      status,
      progress,
      error: extra.error ?? null,
      chunks_created: extra.chunksCreated ?? null,
      finished_at: status === 'processing' ? null : new Date().toISOString(),
    })
    .eq('id', jobId);
}

/**
 * Extract → chunk → embed → store for one owned book. Runs synchronously in
 * the route handler; the client polls GET /api/ai/ingest for status updates.
 */
export async function ingestBook(userId: string, bookId: string): Promise<{ jobId: string; chunksCreated: number }> {
  // Ownership check happens with the user-scoped client (RLS).
  const supabase = createClient();
  const { data: book } = await supabase
    .from('books')
    .select('id, title, book_files(id, storage_path, format)')
    .eq('id', bookId)
    .maybeSingle();
  if (!book) throw new ApiError(404, 'Book not found.', 'not_found');

  const files = (book.book_files ?? []) as { id: string; storage_path: string; format: 'pdf' | 'epub' }[];
  const file = files.find((candidate) => candidate.format === 'pdf') ?? files[0];
  if (!file) {
    throw new ApiError(400, 'Upload a PDF or EPUB file for this book before enabling AI.', 'no_file');
  }

  const admin = createAdminClient();
  const { data: job, error: jobError } = await admin
    .from('ingestion_jobs')
    .insert({
      user_id: userId,
      book_id: bookId,
      status: 'processing',
      progress: PHASE_PROGRESS.downloading,
      started_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (jobError || !job) {
    console.error(`[ingest] book=${bookId} stage=job-create failed:`, jobError);
    throw new ApiError(500, 'Could not start the ingestion job. Please try again.', 'insert_failed');
  }
  const jobId = job.id;

  let stage: IngestStage = 'download';
  const startedAt = Date.now();
  // Pipeline metrics for structured logs (never book content).
  const metrics = { chunks: 0, vectors: 0, inserted: 0, bytes: 0 };

  try {
    // 1) Download the private file (user session honours storage RLS).
    console.info(`[ingest] book=${bookId} stage=download format=${file.format}`);
    const { data: blob, error: downloadError } = await supabase
      .storage
      .from('book-files')
      .download(file.storage_path);
    if (downloadError || !blob) {
      throw new ApiError(404, 'The book file could not be read from storage. Re-upload the file and try again.', 'file_not_found');
    }
    const buffer = Buffer.from(await blob.arrayBuffer());
    metrics.bytes = buffer.length;
    console.info(`[ingest] book=${bookId} stage=download bytes=${buffer.length}`);
    validateFileContent(buffer, file.format);

    // 2) Extract text — PDF and EPUB handled independently.
    stage = 'extract';
    await setJobProgress(jobId, 'processing', PHASE_PROGRESS.extracting);
    let chunks: BookChunk[] = [];
    let wordCount = 0;
    if (file.format === 'pdf') {
      const extraction = await extractPdf(buffer, MAX_INGEST_PAGES);
      console.info(`[ingest] book=${bookId} stage=extract pdfPages=${extraction.pages.length}`);
      chunks = chunkPdfPages(extraction.pages);
      wordCount = extraction.pages.reduce((sum, page) => sum + (page.text.match(/\S+/g)?.length ?? 0), 0);
    } else {
      const extraction = await extractEpub(buffer, MAX_INGEST_CHARS);
      console.info(`[ingest] book=${bookId} stage=extract epubChapters=${extraction.chapters.length}`);
      chunks = chunkEpubChapters(extraction.chapters);
      wordCount = extraction.wordCount;
    }

    // 3) Clean extracted text before validation/embedding/storage.
    //    PostgreSQL text cannot store U+0000; a single NUL in any chunk
    //    rejects the entire Supabase insert batch with SQLSTATE 22P05.
    stage = 'chunk';
    await setJobProgress(jobId, 'processing', PHASE_PROGRESS.chunking);
    let removedNullBytes = 0;
    chunks = chunks.map((chunk) => {
      const cleaned = sanitizeExtractedChunkText(chunk.content);
      if (cleaned.length !== chunk.content.length) {
        removedNullBytes += chunk.content.length - cleaned.length;
      }
      return cleaned === chunk.content ? chunk : { ...chunk, content: cleaned };
    });
    if (removedNullBytes > 0) {
      console.warn(`[ingest] book=${bookId} stage=chunk removedNullBytes=${removedNullBytes}`);
    }
    assertExtractedText(chunks, file.format);
    metrics.chunks = chunks.length;
    console.info(`[ingest] book=${bookId} stage=chunk chunks=${chunks.length} words=${wordCount}`);

    // 4) Embed — adaptive batching, Retry-After-aware retries and per-vector
    //    validation live in the embeddings module; job progress updates per batch.
    stage = 'embed';
    await setJobProgress(jobId, 'processing', PHASE_PROGRESS.embedding);
    const embeddings = await embedTexts(chunks.map((chunk) => chunk.content), (done, total) => {
      const progress = PHASE_PROGRESS.embedding + Math.round((10 * done) / total);
      void setJobProgress(jobId, 'processing', progress).catch(() => undefined);
    });
    assertEmbeddingsReady(chunks, embeddings, getEmbeddingDimensions());
    metrics.vectors = embeddings.length;
    console.info(`[ingest] book=${bookId} stage=embed vectors=${embeddings.length} model=${JINA_EMBEDDING_MODEL}`);

    // 5) Replace old chunks and store new ones — re-indexing the same book
    //    never duplicates chunks because everything is deleted first.
    stage = 'save';
    await setJobProgress(jobId, 'processing', PHASE_PROGRESS.saving);
    const { error: deleteError } = await admin.from('book_chunks').delete().eq('book_id', bookId);
    if (deleteError) {
      console.error(`[ingest] book=${bookId} stage=save delete failed:`, deleteError);
      throw new ApiError(500, 'Could not clear the previous index for this book. Please try again.', 'delete_failed');
    }

    for (let start = 0; start < chunks.length; start += CHUNK_INSERT_BATCH) {
      const rows = chunks.slice(start, start + CHUNK_INSERT_BATCH).map((chunk, offset) => ({
        user_id: userId,
        book_id: bookId,
        book_file_id: file.id,
        chunk_index: start + offset,
        content: sanitizeExtractedChunkText(chunk.content),
        page_number: chunk.pageNumber,
        chapter_index: chunk.chapterIndex,
        chapter_title: chunk.chapterTitle == null ? null : sanitizeExtractedChunkText(chunk.chapterTitle),
        embedding: embeddings[start + offset],
        // Stamp the producing model so retrieval can never mix vectors
        // generated by different embedding models.
        embedding_model: JINA_EMBEDDING_MODEL,
      }));
      // Final guard: Postgres text rejects U+0000 in ANY text column.
      // Check every string value in the payload, not just chunk content.
      const invalidRows = rows
        .map((row, index) => ({
          chunkIndex: start + index,
          fields: Object.entries(row)
            .filter(([, value]) => typeof value === 'string' && value.includes(String.fromCharCode(0)))
            .map(([field]) => field),
        }))
        .filter((entry) => entry.fields.length > 0);
      if (invalidRows.length > 0) {
        console.error(`[ingest] book=${bookId} stage=save nullCharacterGuard removed=${invalidRows.length} rows`);
        for (const entry of invalidRows) {
          const row = rows[entry.chunkIndex - start];
          for (const field of entry.fields) {
            const value = row[field as keyof typeof row];
            if (typeof value === 'string') {
              (row as unknown as Record<string, unknown>)[field] = sanitizeExtractedChunkText(value);
            }
          }
        }
      }

      const { error: insertError } = await admin.from('book_chunks').insert(rows);
      if (insertError) {
        console.error(`[ingest] book=${bookId} stage=save insert failed:`, insertError);
        throw new ApiError(500, 'Could not store the generated embeddings. Please try again.', 'insert_failed');
      }
    }
    console.info(`[ingest] book=${bookId} stage=save done chunks=${chunks.length}`);

    // 6) Verify the index before declaring success — the job is only
    //    completed when every chunk is actually stored with an embedding.
    stage = 'verify';
    const { count: storedCount, error: verifyError } = await admin
      .from('book_chunks')
      .select('id', { count: 'exact', head: true })
      .eq('book_id', bookId)
      .not('embedding', 'is', null);
    if (verifyError || (storedCount ?? 0) < chunks.length) {
      console.error(`[ingest] book=${bookId} stage=verify failed:`, verifyError, `stored=${storedCount}`);
      throw new ApiError(
        500,
        'Index verification found missing chunks — the book was not fully indexed. Please try again.',
        'verification_failed'
      );
    }
    metrics.inserted = storedCount ?? chunks.length;
    console.info(`[ingest] book=${bookId} stage=verify stored=${storedCount}`);
    console.info(
      `[ingest] book=${bookId} completed in ${Date.now() - startedAt}ms — ` +
        `chunks=${metrics.chunks} vectors=${metrics.vectors} inserted=${metrics.inserted} bytes=${metrics.bytes} model=${JINA_EMBEDDING_MODEL}`
    );

    await admin.from('book_files').update({ word_count: wordCount }).eq('id', file.id);
    await setJobProgress(jobId, 'completed', PHASE_PROGRESS.completed, { chunksCreated: chunks.length });

    return { jobId, chunksCreated: chunks.length };
  } catch (err) {
    // Convert ANY failure into a typed, stage-aware ApiError so the client
    // never sees the generic catch-all ("Something went wrong") — full detail
    // goes to server logs only; the job row gets the sanitized message.
    const stageError = toIngestStageError(err, stage, file.format);
    console.error(
      `[ingest] book=${bookId} stage=${stage} failed after=${Date.now() - startedAt}ms ` +
        `chunks=${metrics.chunks} vectors=${metrics.vectors} inserted=${metrics.inserted}:`,
      err
    );
    await setJobProgress(jobId, 'failed', 0, { error: sanitizedJobError(stageError, stage).slice(0, 500) });
    throw stageError;
  }
}

export interface IngestStatusView {
  jobId: string | null;
  status: 'pending' | 'processing' | 'completed' | 'failed' | 'not_started';
  progress: number;
  chunksCreated: number | null;
  error: string | null;
  aiConfigured: boolean;
}

export async function getIngestStatus(bookId: string): Promise<IngestStatusView> {
  const supabase = createClient();
  const { data: job } = await supabase
    .from('ingestion_jobs')
    .select('id, status, progress, chunks_created, error')
    .eq('book_id', bookId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    jobId: job?.id ?? null,
    status: job?.status ?? 'not_started',
    progress: job?.progress ?? 0,
    chunksCreated: job?.chunks_created ?? null,
    error: job?.error ?? null,
    aiConfigured: isAiReady(),
  };
}

// ── Question answering (RAG) ─────────────────────────────────────────────────

function noResultsMessage(bookId: string | null): string {
  return bookId
    ? 'I could not find relevant passages in this book yet. If it was uploaded recently, run “Index for AI” from the book page first — the text needs to be extracted and embedded before I can answer.'
    : 'I could not find relevant passages in your library yet. Index a few books for AI first (book page → “Index for AI”), then ask again.';
}

export async function answerQuestion(
  question: string,
  bookId: string | null,
  matchCount = 8
): Promise<AiAnswer> {
  const chunks = await retrieveRelevantChunks(question, bookId, matchCount);

  if (chunks.length === 0) {
    return { answer: noResultsMessage(bookId), citations: [] };
  }

  const messages = buildRagMessages(
    question,
    chunks.map((chunk) => ({ label: citationLabel(chunk), content: chunk.content }))
  );
  const answer = await chatCompletion(messages, 2048);
  return { answer, citations: toCitations(chunks) };
}

export interface ConversationAnswer extends AiAnswer {
  conversationId: string;
  conversationTitle: string;
}

/**
 * Conversation-aware RAG answering with persistence:
 *   1. resolves (or creates) the user's conversation,
 *   2. saves the user's message IMMEDIATELY (survives provider failures),
 *      skipping the append when it is a retry of the identical last message,
 *   3. weaves the last turns into the prompt for continuity,
 *   4. skips vector search for greetings/small talk,
 *   5. saves the assistant answer ONLY after the model returned usable text,
 *   6. auto-titles new conversations from the first question.
 * Book scoping (one book vs whole library) rides on the question embedding.
 */
async function resolveConversation(
  userId: string,
  input: { question: string; bookId: string | null; conversationId: string | null }
): Promise<{ conversation: ConversationWithMessages; isRetry: boolean; history: { role: 'user' | 'assistant'; content: string }[] }> {
  const conversation: ConversationWithMessages = input.conversationId
    ? await getConversationWithMessages(userId, input.conversationId)
    : { ...(await createConversation(userId, input.bookId)), messages: [] };

  const lastMessage = conversation.messages[conversation.messages.length - 1];
  const isRetry =
    Boolean(lastMessage) &&
    lastMessage.role === 'user' &&
    lastMessage.content === input.question;

  if (!isRetry) {
    await appendMessage(userId, conversation.id, 'user', input.question);
  }
  return {
    conversation,
    isRetry,
    history: conversation.messages.slice(-8).map((message) => ({
      role: message.role,
      content: message.content,
    })),
  };
}

async function persistAssistantTurn(
  userId: string,
  conversation: ConversationWithMessages,
  isFirstExchange: boolean,
  question: string,
  answer: string,
  citations: Citation[]
): Promise<ConversationAnswer> {
  await appendMessage(userId, conversation.id, 'assistant', answer, citations);
  let title = conversation.title;
  if (isFirstExchange) {
    const suggested = question.trim().slice(0, 60);
    if (suggested) {
      await renameConversation(userId, conversation.id, suggested);
      title = suggested;
    }
  }
  return { answer, citations, conversationId: conversation.id, conversationTitle: title };
}

export async function answerInConversation(
  userId: string,
  input: {
    question: string;
    bookId: string | null;
    conversationId: string | null;
    matchCount?: number;
  }
): Promise<ConversationAnswer> {
  const { conversation, isRetry, history } = await resolveConversation(userId, input);
  const isFirstExchange = conversation.messages.length === 0 && !isRetry;

  // Greetings and small talk never hit the vector index (spec requirement).
  if (isSmallTalk(input.question)) {
    const answer = await chatCompletion(
      [
        { role: 'system', content: SMALL_TALK_RULES },
        ...history,
        { role: 'user', content: input.question },
      ],
      600
    );
    return persistAssistantTurn(userId, conversation, isFirstExchange, input.question, answer, []);
  }

  const chunks = await retrieveRelevantChunks(input.question, input.bookId, input.matchCount ?? 8);
  if (chunks.length === 0) {
    return persistAssistantTurn(userId, conversation, isFirstExchange, input.question, noResultsMessage(input.bookId), []);
  }

  const messages = buildRagMessages(
    input.question,
    chunks.map((chunk) => ({ label: citationLabel(chunk), content: chunk.content })),
    history
  );
  const answer = await chatCompletion(messages, 2048);
  return persistAssistantTurn(userId, conversation, isFirstExchange, input.question, answer, toCitations(chunks));
}

// ── Streaming conversation answering (SSE) ───────────────────────────────────

export type ConversationStreamEvent =
  | { type: 'meta'; conversationId: string; conversationTitle: string; citations: Citation[] }
  | { type: 'delta'; text: string }
  | { type: 'done'; conversationId: string; conversationTitle: string; answer: string; citations: Citation[] };

async function* streamChatCompletion(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  maxTokens: number
): AsyncGenerator<string> {
  const openai = getOpenAiClient();
  let stream;
  try {
    stream = await withRetry(
      () =>
        openai.chat.completions.create(
          // stream: true at runtime → the SDK returns an async-iterable Stream.
          { ...buildChatParams(messages, maxTokens), stream: true } as unknown as Parameters<
            typeof openai.chat.completions.create
          >[0]
        ),
      { label: 'nvidia chat stream' }
    );
  } catch (error) {
    throwIfModelMissing(error, CHAT_MODEL);
    throw error;
  }
  const chunks = stream as unknown as AsyncIterable<{ choices?: { delta?: { content?: string } }[] }>;
  for await (const part of chunks) {
    const delta = part.choices?.[0]?.delta?.content;
    if (delta) yield delta;
  }
}

/**
 * Streaming variant of answerInConversation with the same persistence rules:
 * user message saved first, assistant message saved only after the full
 * answer validated non-empty. Yields meta → deltas → done.
 */
export async function* answerInConversationStream(
  userId: string,
  input: {
    question: string;
    bookId: string | null;
    conversationId: string | null;
    matchCount?: number;
  }
): AsyncGenerator<ConversationStreamEvent> {
  const { conversation, isRetry, history } = await resolveConversation(userId, input);
  const isFirstExchange = conversation.messages.length === 0 && !isRetry;

  if (isSmallTalk(input.question)) {
    yield { type: 'meta', conversationId: conversation.id, conversationTitle: conversation.title, citations: [] };
    let text = '';
    for await (const delta of streamChatCompletion(
      [
        { role: 'system', content: SMALL_TALK_RULES },
        ...history,
        { role: 'user', content: input.question },
      ],
      600
    )) {
      text += delta;
      yield { type: 'delta', text: delta };
    }
    const answer = requireVisibleAnswer(text);
    const result = await persistAssistantTurn(userId, conversation, isFirstExchange, input.question, answer, []);
    yield { type: 'done', conversationId: result.conversationId, conversationTitle: result.conversationTitle, answer, citations: [] };
    return;
  }

  const chunks = await retrieveRelevantChunks(input.question, input.bookId, input.matchCount ?? 8);
  const citations = chunks.length > 0 ? toCitations(chunks) : [];
  yield { type: 'meta', conversationId: conversation.id, conversationTitle: conversation.title, citations };

  if (chunks.length === 0) {
    const answer = noResultsMessage(input.bookId);
    const result = await persistAssistantTurn(userId, conversation, isFirstExchange, input.question, answer, []);
    yield { type: 'delta', text: answer };
    yield { type: 'done', conversationId: result.conversationId, conversationTitle: result.conversationTitle, answer, citations: [] };
    return;
  }

  const messages = buildRagMessages(
    input.question,
    chunks.map((chunk) => ({ label: citationLabel(chunk), content: chunk.content })),
    history
  );
  let text = '';
  for await (const delta of streamChatCompletion(messages, 2048)) {
    text += delta;
    yield { type: 'delta', text: delta };
  }
  const answer = requireVisibleAnswer(text);
  const result = await persistAssistantTurn(userId, conversation, isFirstExchange, input.question, answer, citations);
  yield { type: 'done', conversationId: result.conversationId, conversationTitle: result.conversationTitle, answer, citations };
}

// ── Structured actions ───────────────────────────────────────────────────────

export type AiAction = 'book_summary' | 'chapter_summary' | 'quiz' | 'study_notes' | 'key_lessons' | 'explain';

interface ActionChunk {
  book_title: string;
  content: string;
  page_number: number | null;
  chapter_title: string | null;
}

async function loadBookChunks(
  bookId: string,
  options: { chapterIndex?: number; chapterTitle?: string; limit?: number } = {}
): Promise<{ chunks: ActionChunk[]; truncated: boolean }> {
  const supabase = createClient();
  let query = supabase
    .from('book_chunks')
    .select('content, page_number, chapter_index, chapter_title')
    .eq('book_id', bookId)
    .order('chunk_index', { ascending: true });

  if (options.chapterIndex !== undefined) {
    query = query.eq('chapter_index', options.chapterIndex);
  } else if (options.chapterTitle) {
    query = query.ilike('chapter_title', `%${options.chapterTitle.replace(/[,()%]/g, ' ').trim()}%`);
  }

  query = query.limit(options.limit ?? 400);
  const { data, error } = await query;
  if (error) throw new ApiError(500, 'Could not load book content. Please try again.', 'query_failed');

  const rows = (data ?? []) as unknown as ActionChunk[];
  return {
    chunks: rows.map((row) => ({ ...row, book_title: '' })),
    truncated: (data?.length ?? 0) >= (options.limit ?? 400),
  };
}

const ACTION_PROMPTS: Record<AiAction, (title: string, extra: string) => string> = {
  book_summary: (title) =>
    `Summarize the book “${title}” for a reader who wants a faithful overview. Structure your answer as three short labelled parts: OVERVIEW, KEY THEMES, TAKEAWAYS. Cite passages like [1]. If the passages seem to cover only part of the book, say which parts you saw.`,
  chapter_summary: (title, extra) =>
    `Summarize the chapter ${extra} of “${title}”. Give a faithful overview, then 3–5 key points, each cited like [1].`,
  quiz: (title) =>
    `Create a 5-question quiz on “${title}” based only on the passages. Format: "Q1. …" then "Answer: …" on the next line. Mix recall and comprehension questions. Cite the passage each question came from like [1].`,
  study_notes: (title) =>
    `Write compact study notes for “${title}”: definitions worth remembering, core arguments, and a 5-bullet revision checklist. Cite passages like [1].`,
  key_lessons: (title) =>
    `Extract the 5–7 most important lessons from “${title}”. One lesson per line, each with a one-sentence explanation and a citation like [1].`,
  explain: (title, extra) =>
    `Explain the following passage from “${title}” in plain language: unpack difficult terms, give the context, and (if relevant) how it connects to the book's larger ideas. Cite supporting passages like [1].\n\nPassage: ${extra}`,
};

/** User-facing labels for persisted quick actions. */
const ACTION_LABELS: Record<AiAction, string> = {
  book_summary: 'Summarize this book',
  chapter_summary: 'Summarize this chapter',
  quiz: 'Quiz me on this book',
  study_notes: 'Create study notes',
  key_lessons: 'Key lessons',
  explain: 'Explain this passage',
};

/**
 * Runs a structured quick action and — when a conversationId is supplied —
 * persists the prompt, answer and citations to that conversation (creating a
 * book-scoped conversation when null). Undefined conversationId keeps the
 * action ephemeral (the reader's quick-ask panel).
 */
export async function runAiAction(
  userId: string,
  action: AiAction,
  bookId: string,
  options: {
    chapterIndex?: number;
    chapterTitle?: string;
    selection?: string;
    conversationId?: string | null;
  } = {}
): Promise<AiAnswer & { conversationId?: string; conversationTitle?: string }> {
  const { conversationId, ...actionOptions } = options;
  const result = await computeAiAction(action, bookId, actionOptions);
  if (conversationId === undefined) return result;

  // Persist the exchange (retry of a failed action must not duplicate the
  // prompt — same rule as chat).
  const conversation: ConversationWithMessages = conversationId
    ? await getConversationWithMessages(userId, conversationId)
    : { ...(await createConversation(userId, bookId)), messages: [] };
  const lastMessage = conversation.messages[conversation.messages.length - 1];
  const label = `${ACTION_LABELS[action]} — “${result.bookTitle}”`;
  if (!lastMessage || lastMessage.role !== 'user' || lastMessage.content !== label) {
    await appendMessage(userId, conversation.id, 'user', label);
  }
  await appendMessage(userId, conversation.id, 'assistant', result.answer, result.citations);
  let title = conversation.title;
  if (conversation.messages.length === 0 && label.trim()) {
    await renameConversation(userId, conversation.id, label.trim().slice(0, 60));
    title = label.trim().slice(0, 60);
  }
  return { ...result, conversationId: conversation.id, conversationTitle: title };
}

async function computeAiAction(
  action: AiAction,
  bookId: string,
  options: { chapterIndex?: number; chapterTitle?: string; selection?: string } = {}
): Promise<AiAnswer & { bookTitle: string }> {
  const book = await requireOwnedBook(bookId);

  if (action === 'explain') {
    if (!options.selection?.trim()) {
      throw new ApiError(400, 'Select the passage you want explained first.', 'missing_selection');
    }
    const chunks = await retrieveRelevantChunks(options.selection.slice(0, 1000), bookId, 6);
    const messages = buildRagMessages(
      ACTION_PROMPTS.explain(book.title, options.selection.slice(0, 4000)),
      chunks.map((chunk) => ({ label: citationLabel(chunk), content: chunk.content }))
    );
    const answer = await chatCompletion(messages, 2048);
    return { answer, citations: toCitations(chunks), bookTitle: book.title };
  }

  if (action === 'chapter_summary') {
    const { chunks } = await loadBookChunks(bookId, {
      chapterIndex: options.chapterIndex,
      chapterTitle: options.chapterTitle,
      limit: 80,
    });
    if (chunks.length === 0) {
      return {
        answer: 'I could not find that chapter in the indexed text. Check the chapter name, or re-index the book.',
        citations: [],
        bookTitle: book.title,
      };
    }
    const context = chunks.map((chunk) => ({
      label: `${book.title} — ${chunk.chapter_title ?? 'chapter'}`,
      content: chunk.content,
    }));
    const label = options.chapterTitle ? `“${options.chapterTitle}”` : options.chapterIndex !== undefined ? `#${options.chapterIndex + 1}` : '';
    const answer = await chatCompletion(
      buildRagMessages(ACTION_PROMPTS.chapter_summary(book.title, label), context),
      2048
    );
    return {
      answer,
      citations: context.map((chunk, index) => ({
        index: index + 1,
        book_id: bookId,
        book_title: book.title,
        page_number: chunks[index].page_number ?? null,
        chapter_title: chunks[index].chapter_title ?? null,
        snippet: chunk.content.slice(0, 220),
        similarity: 1,
      })),
      bookTitle: book.title,
    };
  }

  // Whole-book actions work from a stratified sample of the indexed text.
  const { chunks } = await loadBookChunks(bookId, { limit: 400 });
  if (chunks.length === 0) {
    return {
      answer: `“${book.title}” has not been indexed for AI yet. Open the book page and run “Index for AI”, then try again.`,
      citations: [],
      bookTitle: book.title,
    };
  }

  const sampled = stratifiedSample(chunks, 36);
  const context = sampled.map((chunk) => ({
    label: `${book.title}${chunk.page_number != null ? ` — p. ${chunk.page_number}` : chunk.chapter_title ? ` — ${chunk.chapter_title}` : ''}`,
    content: chunk.content,
  }));
  const answer = await chatCompletion(buildRagMessages(ACTION_PROMPTS[action](book.title, ''), context), 2048);
  return {
    answer,
    citations: context.map((chunk, index) => ({
      index: index + 1,
      book_id: bookId,
      book_title: book.title,
      page_number: sampled[index].page_number ?? null,
      chapter_title: sampled[index].chapter_title ?? null,
      snippet: chunk.content.slice(0, 220),
      similarity: 1,
    })),
    bookTitle: book.title,
  };
}
