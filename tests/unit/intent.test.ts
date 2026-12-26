import { describe, expect, it } from 'vitest';
import { isSmallTalk } from '@/lib/ai/intent';

describe('isSmallTalk — intent classification', () => {
  it('detects greetings and pleasantries (no retrieval needed)', () => {
    expect(isSmallTalk('Hello')).toBe(true);
    expect(isSmallTalk('hi there')).toBe(true);
    expect(isSmallTalk('Hey!')).toBe(true);
    expect(isSmallTalk('Good evening')).toBe(true);
    expect(isSmallTalk('thanks')).toBe(true);
    expect(isSmallTalk('How are you?')).toBe(true);
    expect(isSmallTalk('What are you?')).toBe(true);
    expect(isSmallTalk('ok')).toBe(true);
    expect(isSmallTalk('bye')).toBe(true);
  });

  it('routes book and library questions through RAG', () => {
    expect(isSmallTalk('What are the main lessons in this book?')).toBe(false);
    expect(isSmallTalk('Compare the concepts discussed in my psychology books.')).toBe(false);
    expect(isSmallTalk('hello, what did the author say about focus?')).toBe(false);
    expect(isSmallTalk('Summarize chapter 3')).toBe(false);
    expect(isSmallTalk('who wrote Meditations?')).toBe(false);
  });

  it('never flags long questions even if they start conversationally', () => {
    const longQuestion =
      'Hello, I have been reading several books on stoicism lately and I would like a detailed comparison of how each author defines control, with page references from my library.';
    expect(isSmallTalk(longQuestion)).toBe(false);
  });
});
