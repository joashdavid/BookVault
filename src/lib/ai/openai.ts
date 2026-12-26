import OpenAI from 'openai';
import { ApiError } from '@/lib/api';

let cachedClient: OpenAI | null = null;

/**
 * NVIDIA — chat completion provider (SERVER-ONLY). Embeddings live in ./jina;
 * the two providers are configured independently and this module must not read
 * Jina env vars.
 *
 * Env (server-side only, never NEXT_PUBLIC_*):
 *   NVIDIA_API_KEY         chat provider key (API_KEY / OPENAI_API_KEY remain
 *                          honored as legacy aliases for existing deployments)
 *   NVIDIA_BASE_URL        OpenAI-compatible endpoint (legacy OPENAI_BASE_URL)
 *   OPENAI_CHAT_MODEL      chat model override
 *   OPENAI_CHAT_MAX_TOKENS output budget per completion (default 4096)
 *   NVIDIA_ENABLE_THINKING 'true' to let reasoning models think (default off)
 */
const API_KEY =
  process.env.NVIDIA_API_KEY || process.env.API_KEY || process.env.OPENAI_API_KEY;
const BASE_URL =
  process.env.NVIDIA_BASE_URL ||
  process.env.OPENAI_BASE_URL ||
  'https://integrate.api.nvidia.com/v1';

export function isOpenAiConfigured(): boolean {
  return Boolean(API_KEY);
}

export function getOpenAiClient(): OpenAI {
  if (!API_KEY) {
    throw new ApiError(
      503,
      'AI chat is not configured. Add NVIDIA_API_KEY to the server environment (see .env.example).',
      'chat_not_configured'
    );
  }
  if (!cachedClient) {
    cachedClient = new OpenAI({ apiKey: API_KEY, baseURL: BASE_URL });
  }
  return cachedClient;
}

export const CHAT_MODEL =
  process.env.OPENAI_CHAT_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b';

/** Output budget — generous enough that reasoning leftovers never truncate the
 * answer, hard-capped so generation can never run unbounded. */
export const CHAT_MAX_TOKENS = (() => {
  const parsed = Number(process.env.OPENAI_CHAT_MAX_TOKENS);
  return Number.isFinite(parsed) && parsed >= 256 && parsed <= 8192 ? Math.round(parsed) : 4096;
})();

const THINKING_ENABLED = process.env.NVIDIA_ENABLE_THINKING === 'true';

/**
 * Builds the chat-completion request body for NVIDIA reasoning hybrids.
 *
 * `chat_template_kwargs: { enable_thinking: false }` disables the model's
 * internal <think> pass. Nemotron spends the token budget on hidden reasoning
 * before answering, so with small budgets the visible `message.content` came
 * back EMPTY — the root cause of the "empty_completion" errors. The OpenAI
 * SDK does not know this NVIDIA-specific field, so it is forwarded through
 * `extra_body`, the SDK's documented passthrough for non-standard parameters
 * (it lands in the raw HTTP body — verified by tests and scripts/ai-probe.mjs).
 */
export function buildChatParams(
  messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
  maxTokens: number = CHAT_MAX_TOKENS
) {
  return {
    model: CHAT_MODEL,
    messages,
    temperature: 0.3,
    max_tokens: Math.min(Math.max(Math.round(maxTokens), 256), 8192),
    stream: false,
    // NVIDIA NIM extension — reaches the HTTP request verbatim (SDK passthrough).
    chat_template_kwargs: THINKING_ENABLED
      ? { enable_thinking: true }
      : { enable_thinking: false },
  };
}

/** A reasoning model may leak <think>…</think> blocks into content. */
function stripThinkingBlocks(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

/**
 * Validates accumulated stream text before it is shown/persisted. Same
 * contract as extractAssistantText: empty visible answer → loud error.
 */
export function requireVisibleAnswer(text: string, finishReason?: string | null): string {
  const visible = stripThinkingBlocks(text);
  if (!visible) {
    console.error(
      '[nvidia] empty stream completion —',
      `finish_reason=${finishReason ?? 'unknown'}`,
      'content_chars=0'
    );
    if (finishReason === 'length') {
      throw new ApiError(
        502,
        'The AI spent its whole token budget without producing an answer. Increase OPENAI_CHAT_MAX_TOKENS or disable reasoning (NVIDIA_ENABLE_THINKING=false).',
        'empty_completion'
      );
    }
    throw new ApiError(502, 'The AI model returned an empty response. Please try again.', 'empty_completion');
  }
  return visible;
}

export interface CompletionDiagnostics {
  finishReason: string | null;
  usage: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } | null;
  contentChars: number;
  reasoningChars: number;
}

/**
 * Validates and extracts the usable assistant text from a completion.
 * Throws `empty_completion` (with server-side diagnostics) when the model
 * produced no visible answer — e.g. thinking consumed the budget
 * (finish_reason "length" + empty content) or the provider failed silently.
 * Never includes API keys or message content in errors/logs.
 */
export function extractAssistantText(
  completion: OpenAI.Chat.Completions.ChatCompletion
): { text: string; diagnostics: CompletionDiagnostics } {
  const choice = completion.choices?.[0];
  const message = choice?.message as
    | (OpenAI.Chat.Completions.ChatCompletionMessage & { reasoning_content?: string | null })
    | undefined;
  const reasoning = message?.reasoning_content ?? '';
  const rawContent = message?.content ?? '';
  const text = stripThinkingBlocks(String(rawContent));

  const diagnostics: CompletionDiagnostics = {
    finishReason: choice?.finish_reason ?? null,
    usage: completion.usage
      ? {
          prompt_tokens: completion.usage.prompt_tokens,
          completion_tokens: completion.usage.completion_tokens,
          total_tokens: completion.usage.total_tokens,
        }
      : null,
    contentChars: text.length,
    reasoningChars: reasoning.length,
  };

  if (!text) {
    console.error(
      '[nvidia] empty completion —',
      `finish_reason=${diagnostics.finishReason ?? 'unknown'}`,
      `content_chars=0`,
      `reasoning_chars=${diagnostics.reasoningChars}`,
      `tokens=${JSON.stringify(diagnostics.usage)}`
    );
    if (diagnostics.finishReason === 'length') {
      throw new ApiError(
        502,
        'The AI spent its whole token budget without producing an answer. Increase OPENAI_CHAT_MAX_TOKENS or disable reasoning (NVIDIA_ENABLE_THINKING=false).',
        'empty_completion'
      );
    }
    throw new ApiError(
      502,
      'The AI model returned an empty response. Please try again.',
      'empty_completion'
    );
  }

  if (diagnostics.finishReason && !['stop', 'length'].includes(diagnostics.finishReason)) {
    // content_filter etc. — surface the termination reason.
    console.warn(`[nvidia] unusual finish_reason: ${diagnostics.finishReason}`);
  }

  return { text, diagnostics };
}

/**
 * Provider 404s ("404 page not found", `gateway_rejected`) usually mean the
 * model is not served on the endpoint — otherwise an opaque error. Translate
 * them into an actionable message; non-404 errors pass through untouched.
 */
export function throwIfModelMissing(error: unknown, model: string): void {
  const status = (error as { status?: number } | null)?.status;
  if (status !== 404) return;
  throw new ApiError(
    502,
    `The chat model "${model}" was not found at the configured AI endpoint (404). ` +
      'Run "npm run ai:probe" to list the models available to your key, then set ' +
      'OPENAI_CHAT_MODEL in the environment accordingly.',
    'ai_model_not_found'
  );
}
