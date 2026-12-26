import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';

/**
 * NVIDIA completion correctness: reasoning disabled in the outgoing request,
 * token budget sane, and empty/reasoning-only responses rejected loudly.
 */
import {
  buildChatParams,
  extractAssistantText,
  requireVisibleAnswer,
  CHAT_MODEL,
  throwIfModelMissing,
} from '@/lib/ai/openai';

const completionFrom = (choice: Record<string, unknown>, usage?: Record<string, unknown>) =>
  ({
    id: 'cmpl-1',
    object: 'chat.completion',
    created: 1,
    model: CHAT_MODEL,
    choices: [choice],
    usage: usage ?? { prompt_tokens: 10, completion_tokens: 50, total_tokens: 60 },
  }) as never;

describe('buildChatParams — NVIDIA request construction', () => {
  it('disables reasoning via chat_template_kwargs (sent verbatim in the HTTP body)', () => {
    const params = buildChatParams([{ role: 'user', content: 'hello' }]) as Record<string, unknown>;
    expect(params.chat_template_kwargs).toEqual({ enable_thinking: false });
  });

  it('keeps the OpenAI-compatible envelope intact', () => {
    const params = buildChatParams([{ role: 'user', content: 'hello' }], 4096) as Record<
      string,
      unknown
    >;
    expect(params.model).toBe('nvidia/nemotron-3.5-lightning-30b-a3b');
    expect(params.max_tokens).toBe(4096);
    expect(params.stream).toBe(false);
    expect((params.messages as { content: string }[])[0].content).toBe('hello');
  });

  it('clamps the token budget to a sane range (never unbounded)', () => {
    expect((buildChatParams([], 999999) as { max_tokens: number }).max_tokens).toBe(8192);
    expect((buildChatParams([], 1) as { max_tokens: number }).max_tokens).toBe(256);
  });
});

describe('extractAssistantText — response validation', () => {
  it('accepts a normal visible answer', () => {
    const { text, diagnostics } = extractAssistantText(
      completionFrom({ finish_reason: 'stop', message: { role: 'assistant', content: 'I am doing well, thanks!' } })
    );
    expect(text).toBe('I am doing well, thanks!');
    expect(diagnostics.finishReason).toBe('stop');
    expect(diagnostics.usage?.total_tokens).toBe(60);
  });

  it('strips leaked <think> blocks from content', () => {
    const { text } = extractAssistantText(
      completionFrom({
        finish_reason: 'stop',
        message: { role: 'assistant', content: '<think>pondering…</think>The visible answer.' },
      })
    );
    expect(text).toBe('The visible answer.');
  });

  it('rejects reasoning-only responses (empty content) with a diagnostic error', () => {
    expect(() =>
      extractAssistantText(
        completionFrom({
          finish_reason: 'stop',
          message: { role: 'assistant', content: '', reasoning_content: 'lots of hidden thinking' },
        })
      )
    ).toThrowError(/empty response/);
  });

  it('gives an actionable error when thinking burned the budget (finish_reason=length)', () => {
    expect(() =>
      extractAssistantText(
        completionFrom({ finish_reason: 'length', message: { role: 'assistant', content: '' } })
      )
    ).toThrowError(/token budget/);
  });
});

describe('requireVisibleAnswer — streamed answer validation', () => {
  it('returns visible text when the stream produced content', () => {
    expect(requireVisibleAnswer('<think>hmm</think>The answer.')).toBe('The answer.');
  });

  it('rejects empty stream accumulation before persistence', () => {
    expect(() => requireVisibleAnswer('')).toThrowError(/empty response/);
    expect(() => requireVisibleAnswer('<think>only thinking</think>')).toThrowError(/empty response/);
    expect(() => requireVisibleAnswer('', 'length')).toThrowError(/token budget/);
  });
});

describe('throwIfModelMissing', () => {
  it('passes through non-404 provider errors untouched', () => {
    const error = Object.assign(new Error('rate limited'), { status: 429 });
    expect(() => throwIfModelMissing(error, CHAT_MODEL)).not.toThrow();
  });
});
