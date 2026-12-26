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

/** Ingestion pipeline stages, in execution order. */
export type IngestStage = 'download' | 'extract' | 'chunk' | 'embed' | 'save' | 'verify';

/**
 * Converts ANY pipeline exception into a typed ApiError that names the failing
 * stage, so the HTTP response is always actionable instead of the generic
 * "Something went wrong" catch-all. This was the production symptom: raw
 * pdfjs/EPUB parser exceptions (InvalidPDFException, network errors) escaped
 * as untyped errors and surfaced as HTTP 500 internal_error.
 *
 * Contract:
 *  - ApiError            → passes through untouched (already typed per stage)
 *  - JinaApiError 429    → 429 rate limit (retry later)
 *  - JinaApiError 0      → 504 network/timeout (retryable)
 *  - JinaApiError other  → 502 provider failure
 *  - raw error in stage  → 502/500 with a stage-specific message
 * Never includes API keys, stack traces or book content in the message.
 */
export function toIngestStageError(
  err: unknown,
  stage: IngestStage,
  format: 'pdf' | 'epub'
): ApiError {
  if (err instanceof ApiError) return err;

  // Provider-shaped errors (from ./jina via ./retry): map by status.
  const status = (err as { status?: number; name?: string } | null)?.status;
  const isJina = (err as { name?: string } | null)?.name === 'JinaApiError';
  if (isJina || (typeof status === 'number' && (status === 0 || status === 429 || status >= 500))) {
    if (status === 429) {
      return new ApiError(
        429,
        'Jina API rate limit reached. The pipeline already retried with backoff — please try again in a moment.',
        'embeddings_rate_limited'
      );
    }
    if (status === 0) {
      return new ApiError(
        504,
        'Embedding generation failed: the request to the embedding provider timed out or the network connection failed. Please try again.',
        'embeddings_timeout'
      );
    }
    return new ApiError(
      502,
      'Embedding generation failed: the embedding provider returned an error. Verify the configuration with "npm run ai:probe".',
      'embeddings_provider_error'
    );
  }

  switch (stage) {
    case 'download':
      return new ApiError(
        500,
        'Unable to download the book file from storage. Re-upload the file if this persists.',
        'download_failed'
      );
    case 'extract':
      return new ApiError(
        502,
        format === 'pdf'
          ? 'PDF text extraction failed — the file may be corrupted, password-protected or malformed. Try re-uploading it.'
          : 'EPUB text extraction failed — the file may be corrupted or malformed. Try re-uploading it.',
        'extraction_failed'
      );
    case 'chunk':
      return new ApiError(
        500,
        'Chunk generation failed while preparing the text for embeddings. Please try again.',
        'chunking_failed'
      );
    case 'embed':
      return new ApiError(
        502,
        'Embedding generation failed unexpectedly. Check the server logs, or run "npm run ai:probe".',
        'embeddings_provider_error'
      );
    case 'save':
      return new ApiError(
        500,
        'Database insertion failed while storing the embeddings. Please try again.',
        'insert_failed'
      );
    case 'verify':
      return new ApiError(
        500,
        'Index verification failed — the book was not fully indexed. Please try again.',
        'verification_failed'
      );
    default:
      return new ApiError(500, 'Indexing failed unexpectedly. Please try again.', 'internal_error');
  }
}
