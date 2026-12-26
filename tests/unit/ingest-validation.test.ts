import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import {
  assertEmbeddingsReady,
  assertExtractedText,
  hasNoTextLayer,
  sanitizedJobError,
} from '@/lib/ai/ingest-validation';
import type { BookChunk } from '@/lib/ai/chunking';

const chunk = (content: string): BookChunk => ({
  content,
  pageNumber: null,
  chapterIndex: null,
  chapterTitle: null,
});

describe('text validation before embedding', () => {
  it('detects scanned pages (whitespace and punctuation only)', () => {
    expect(hasNoTextLayer('  . , - \n ')).toBe(true);
    expect(hasNoTextLayer('Once upon a time')).toBe(false);
  });

  it('throws a clear 422 for a scanned PDF with no text layer', () => {
    try {
      assertExtractedText([], 'pdf');
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      const apiError = err as ApiError;
      expect(apiError.status).toBe(422);
      expect(apiError.message).toMatch(/scan without a text layer/);
    }
  });

  it('throws for an EPUB without readable text', () => {
    expect(() => assertExtractedText([], 'epub')).toThrowError(/EPUB/);
  });
});

describe('vector validation before database insertion', () => {
  const chunks = [chunk('a'), chunk('b')];
  const vec768 = () => Array.from({ length: 768 }, () => 0.5);

  it('accepts vectors that match the chunk count and dimensionality', () => {
    expect(() => assertEmbeddingsReady(chunks, [vec768(), vec768()], 768)).not.toThrow();
  });

  it('rejects count mismatches so the index never half-fills', () => {
    expect(() => assertEmbeddingsReady(chunks, [vec768()], 768)).toThrowError(/aborting/);
  });

  it('rejects wrong dimensionality', () => {
    expect(() => assertEmbeddingsReady(chunks, [vec768(), [0.1, 0.2]], 768)).toThrowError(/wrong shape/);
  });

  it('rejects non-finite vector values', () => {
    const bad = vec768();
    bad[10] = Number.NaN;
    expect(() => assertEmbeddingsReady(chunks, [vec768(), bad], 768)).toThrowError(/wrong shape/);
  });
});

describe('sanitized job errors', () => {
  it('keeps already-safe ApiError messages', () => {
    expect(sanitizedJobError(new ApiError(422, 'No extractable text found', 'no_text'), 'extract')).toBe(
      'No extractable text found'
    );
  });

  it('hides unexpected internals and names the failing stage', () => {
    const hidden = sanitizedJobError(new Error('ECONNRESET secret-token=abc'), 'embed');
    expect(hidden).toMatch(/embed stage/);
    expect(hidden).not.toContain('secret-token');
  });
});
