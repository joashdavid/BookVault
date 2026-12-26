import { getEmbeddingDimensions, JINA_EMBEDDING_MODEL, jinaEmbed, JinaApiError } from './jina';
import { withRetry } from './retry';
import { ApiError } from '@/lib/api';

// Adaptive batching: starts here, halves on rate limits, recovers on success.
export const INITIAL_BATCH_SIZE = 8;
export const MIN_BATCH_SIZE = 2;
export const MAX_BATCH_SIZE = 16;
// jina-embeddings-v5-text-nano has an 8K-token context; 6k chars stays safely
// inside it even for dense text.
const MAX_INPUT_CHARS = 6_000;

export type EmbeddingTaskType = 'retrieval.passage' | 'retrieval.query';

let batchSize = INITIAL_BATCH_SIZE;
export function currentBatchSize(): number {
  return batchSize;
}
export function resetAdaptiveBatchSize(): void {
  batchSize = INITIAL_BATCH_SIZE;
}

/**
 * Map provider errors to safe, actionable client messages. Never includes
 * API keys or document content; the full error only reaches server logs.
 */
function sanitizeProviderError(error: unknown): ApiError {
  const status = (error as { status?: number } | null)?.status;
  if (status === 429) {
    return new ApiError(
      429,
      'The embedding provider is rate limiting requests. The pipeline slows down and retries automatically — please try again shortly.',
      'embeddings_rate_limited'
    );
  }
  return new ApiError(
    502,
    'The embedding provider request failed. Check the server logs, or run "npm run ai:probe" to verify your configuration.',
    'embeddings_provider_error'
  );
}

function describeForLogs(error: unknown): string {
  if (error instanceof JinaApiError) {
    return `JinaApiError (status ${error.status}): ${error.message.slice(0, 160)}`;
  }
  if (error instanceof Error) {
    const status = (error as { status?: unknown }).status;
    // Truncate: provider messages can echo request metadata, never log bodies.
    return `${error.name}${status != null ? ` (status ${status})` : ''}: ${error.message.slice(0, 160)}`;
  }
  return typeof error;
}

/**
 * Batch-embed texts with jina-embeddings-v5-text-nano (768 dims by default).
 * Order of the output matches the order of the input; every vector is
 * validated against the configured dimensionality before use, and passages
 * and queries always use the same model and dimensionality. `onProgress`
 * reports (done, total) after each batch so ingestion jobs can show real
 * progress.
 */
async function embedBatch(
  texts: string[],
  taskType: EmbeddingTaskType,
  onProgress?: (done: number, total: number) => void
): Promise<number[][]> {
  if (texts.length === 0) return [];
  const dimensions = getEmbeddingDimensions();
  const embeddings: number[][] = [];
  // Cursor-based batching ensures adapting the batch size never skips inputs.
  let cursor = 0;
  let runBatchSize = Math.min(MAX_BATCH_SIZE, Math.max(MIN_BATCH_SIZE, batchSize));

  while (cursor < texts.length) {
    const batch = texts
      .slice(cursor, cursor + runBatchSize)
      .map((text) => (text.length > MAX_INPUT_CHARS ? text.slice(0, MAX_INPUT_CHARS) : text));

    let vectors: number[][];
    try {
      vectors = await withRetry(() => jinaEmbed(batch, taskType, dimensions), {
        label: `jina embeddings (${taskType}, batch=${batch.length})`,
        maxAttempts: Number(process.env.JINA_RETRY_MAX_ATTEMPTS) || 5,
        baseDelayMs: Number(process.env.JINA_RETRY_BASE_DELAY_MS) || 2_000,
        maxDelayMs: Number(process.env.JINA_RETRY_MAX_DELAY_MS) || 60_000,
      });
    } catch (error) {
      if ((error as { status?: number }).status === 429) {
        runBatchSize = Math.max(MIN_BATCH_SIZE, Math.floor(runBatchSize / 2));
        batchSize = Math.min(batchSize, runBatchSize);
        console.warn(`[embeddings] rate limited; next batch size=${runBatchSize}`);
      }
      console.error(`[embeddings] ${describeForLogs(error)}`);
      throw sanitizeProviderError(error);
    }

    if (vectors.length !== batch.length) {
      throw new ApiError(502, 'The embedding provider returned fewer vectors than inputs. Please try again.', 'embeddings_count_mismatch');
    }
    for (const vector of vectors) {
      if (vector.length !== dimensions || vector.some((value) => !Number.isFinite(value))) {
        throw new ApiError(502, `The embedding provider returned a vector of the wrong shape (expected ${dimensions} dimensions). Verify JINA_EMBEDDING_DIMENSIONS matches the model output.`, 'embeddings_dimension_mismatch');
      }
      embeddings.push(vector);
    }

    cursor += batch.length;
    if (runBatchSize < MAX_BATCH_SIZE) runBatchSize = Math.min(MAX_BATCH_SIZE, runBatchSize + 1);
    batchSize = runBatchSize;
    onProgress?.(cursor, texts.length);
  }
  return embeddings;
}

/** Embeds document passages (chunk contents) for storage. */
export function embedTexts(
  texts: string[],
  onProgress?: (done: number, total: number) => void
): Promise<number[][]> {
  return embedBatch(texts, 'retrieval.passage', onProgress);
}

/** Embeds a user query — same model and dimensions as document embeddings. */
export async function embedQuery(text: string): Promise<number[]> {
  const vectors = await embedBatch([text], 'retrieval.query');
  const vector = vectors[0];
  if (!vector) {
    throw new ApiError(
      502,
      'The embedding provider returned no vector for the query.',
      'embeddings_provider_error'
    );
  }
  return vector;
}
