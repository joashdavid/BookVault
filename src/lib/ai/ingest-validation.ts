import { ApiError } from '@/lib/api';
import type { BookChunk } from '@/lib/ai/chunking';

/**
 * Pure validation helpers for the ingestion pipeline — kept free of I/O so
 * they are unit-testable in isolation (see tests/unit/ingest-validation).
 */

/** True when a PDF page has no usable text layer (e.g. scanned book). */
export function hasNoTextLayer(text: string): boolean {
  // Whitespace plus bare punctuation is treated as "no text".
  return text.replace(/[\s\p{P}\p{S}]/gu, '').length === 0;
}

/**
 * Validates extracted text before any embeddings are generated. Throws a
 * clear, user-facing ApiError that the ingestion job surfaces verbatim.
 */
export function assertExtractedText(chunks: BookChunk[], format: 'pdf' | 'epub'): void {
  if (chunks.length === 0) {
    throw new ApiError(
      422,
      format === 'pdf'
        ? 'No extractable text found — this PDF looks like a scan without a text layer, so it cannot be indexed for AI.'
        : 'No extractable text found — this EPUB has no readable text content, so it cannot be indexed for AI.',
      'no_text'
    );
  }
}

/**
 * Validates embeddings right before database insertion: the count must match
 * the chunk count and every vector must have the configured dimensionality.
 * Prevents half-indexed books from ever reaching pgvector.
 */
export function assertEmbeddingsReady(
  chunks: BookChunk[],
  embeddings: number[][],
  expectedDimensions: number
): void {
  if (embeddings.length !== chunks.length) {
    throw new ApiError(
      502,
      `Embedding generation produced ${embeddings.length} vectors for ${chunks.length} chunks — aborting so the index stays consistent. Please try again.`,
      'embeddings_count_mismatch'
    );
  }
  const bad = embeddings.findIndex(
    (vector) => vector.length !== expectedDimensions || vector.some((v) => !Number.isFinite(v))
  );
  if (bad !== -1) {
    throw new ApiError(
      502,
      `Embedding ${bad} had the wrong shape (expected ${expectedDimensions} dimensions). Verify JINA_EMBEDDING_DIMENSIONS matches the model output.`,
      'embeddings_dimension_mismatch'
    );
  }
}

/**
 * Builds the message stored on a failed ingestion job. ApiError messages are
 * already safe; anything else becomes a generic line — stack traces, driver
 * messages and secrets never reach the client.
 */
export function sanitizedJobError(err: unknown, stage: string): string {
  if (err instanceof ApiError) return err.message;
  return `Indexing failed during the ${stage} stage. Check the server logs and try again.`;
}
