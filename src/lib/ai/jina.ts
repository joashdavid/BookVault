import { ApiError } from '@/lib/api';

/**
 * Jina AI — embedding provider (SERVER-ONLY, never import from client code).
 * Replaces Google Gemini, whose free-tier rate limits (HTTP 429) repeatedly
 * broke book indexing. Chat completion stays on NVIDIA (see ./openai); the
 * two providers are configured independently.
 *
 * API: POST https://api.jina.ai/v1/embeddings (OpenAI-compatible shape)
 *   { model, task: "retrieval.passage" | "retrieval.query", dimensions, input: string[] }
 *
 * Env (server-side only, never NEXT_PUBLIC_*):
 *   JINA_API_KEY               Jina AI key (jina.ai → API Keys)
 *   JINA_EMBEDDING_MODEL       default jina-embeddings-v5-text-nano
 *   JINA_EMBEDDING_DIMENSIONS  Matryoshka sizes 32…768 (default 768)
 */
const API_BASE = 'https://api.jina.ai/v1';

const API_KEY = process.env.JINA_API_KEY || '';

export const JINA_EMBEDDING_MODEL =
  process.env.JINA_EMBEDDING_MODEL || 'jina-embeddings-v5-text-nano';

/** Matryoshka truncation sizes supported by jina-embeddings-v5-text-nano. */
export const SUPPORTED_EMBEDDING_DIMENSIONS = [32, 64, 128, 256, 512, 768] as const;

export type JinaTask = 'retrieval.passage' | 'retrieval.query';

/** Validates JINA_EMBEDDING_DIMENSIONS; throws a clear error on bad config. */
export function getEmbeddingDimensions(): number {
  const raw = process.env.JINA_EMBEDDING_DIMENSIONS;
  if (raw === undefined || raw === '') return 768;
  const parsed = Number(raw);
  if (
    !Number.isInteger(parsed) ||
    !(SUPPORTED_EMBEDDING_DIMENSIONS as readonly number[]).includes(parsed)
  ) {
    throw new ApiError(
      500,
      `JINA_EMBEDDING_DIMENSIONS="${raw}" is not supported by ${JINA_EMBEDDING_MODEL}. Use one of: ${SUPPORTED_EMBEDDING_DIMENSIONS.join(', ')}.`,
      'bad_embedding_dimensions'
    );
  }
  return parsed;
}

export function isJinaConfigured(): boolean {
  return Boolean(API_KEY);
}

/** Provider error with the HTTP status and any Retry-After hint attached. */
export class JinaApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'JinaApiError';
  }
}

interface JinaEmbeddingResponse {
  data?: { index?: number; embedding?: number[] }[];
}

/** Parses the Retry-After header (seconds or HTTP-date); preserving cooldowns up to 5 minutes. */
function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 300_000);
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.min(Math.max(date - Date.now(), 0), 300_000);
  return undefined;
}

/**
 * Low-level Jina embeddings call. Throws JinaApiError (with status and
 * Retry-After) so the retry layer can decide what to do; never logs inputs.
 */
export async function jinaEmbed(
  texts: string[],
  task: JinaTask,
  dimensions: number
): Promise<number[][]> {
  if (!API_KEY) {
    throw new ApiError(
      503,
      'Embeddings are not configured. Add JINA_API_KEY to the server environment (see .env.example).',
      'embeddings_not_configured'
    );
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE}/embeddings`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: JINA_EMBEDDING_MODEL,
        task,
        dimensions,
        input: texts,
      }),
      // Embeddings must not hang a serverless function: 60 s per attempt.
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    // Network failure or timeout — retryable, no status.
    throw new JinaApiError(0, error instanceof Error ? error.message : 'network error');
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new JinaApiError(
      response.status,
      `HTTP ${response.status}: ${body.slice(0, 160) || response.statusText}`,
      parseRetryAfter(response.headers.get('retry-after'))
    );
  }

  const payload = (await response.json().catch(() => ({}))) as JinaEmbeddingResponse;
  const items = payload.data ?? [];
  if (items.length !== texts.length) {
    throw new JinaApiError(502, 'provider returned fewer vectors than inputs');
  }
  // The API guarantees order (data[i] corresponds to input[i]); sort by index
  // defensively when the field is present, mirroring OpenAI semantics.
  const ordered = [...items]
    .map((item, position) => ({ index: item.index ?? position, embedding: item.embedding ?? [] }))
    .sort((a, b) => a.index - b.index)
    .map((item) => item.embedding);
  return ordered;
}
