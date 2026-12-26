import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api';
import { toIngestStageError } from '@/lib/ai/ingest-validation';

/**
 * Every ingestion failure must surface as a typed, stage-aware ApiError —
 * the production bug was raw parser exceptions escaping as the generic
 * "internal_error / Something went wrong" HTTP 500.
 */
describe('toIngestStageError — stage-aware error mapping', () => {
  it('passes typed ApiErrors through untouched', () => {
    const original = new ApiError(422, 'No extractable text found.', 'no_text');
    const mapped = toIngestStageError(original, 'chunk', 'pdf');
    expect(mapped).toBe(original);
    expect(mapped.code).toBe('no_text');
  });

  it('maps a raw PDF parser exception to extraction_failed', () => {
    const mapped = toIngestStageError(new Error('InvalidPDFException: bogus xref'), 'extract', 'pdf');
    expect(mapped.status).toBe(502);
    expect(mapped.code).toBe('extraction_failed');
    expect(mapped.message).toContain('PDF text extraction failed');
    expect(mapped.message).not.toContain('bogus xref'); // no internals leak
  });

  it('maps a raw EPUB parser exception to extraction_failed', () => {
    const mapped = toIngestStageError(new TypeError('Cannot read properties of undefined'), 'extract', 'epub');
    expect(mapped.code).toBe('extraction_failed');
    expect(mapped.message).toContain('EPUB text extraction failed');
  });

  it('maps Jina 429 to a rate-limit message and Jina 0 to a timeout message', () => {
    const rateLimited = toIngestStageError(
      Object.assign(new Error('rate limited'), { name: 'JinaApiError', status: 429 }),
      'embed',
      'pdf'
    );
    expect(rateLimited.status).toBe(429);
    expect(rateLimited.code).toBe('embeddings_rate_limited');

    const timeout = toIngestStageError(
      Object.assign(new Error('network error'), { name: 'JinaApiError', status: 0 }),
      'embed',
      'pdf'
    );
    expect(timeout.status).toBe(504);
    expect(timeout.code).toBe('embeddings_timeout');
  });

  it('maps download/save/verify stage failures with the right code', () => {
    expect(toIngestStageError(new Error('ECONNRESET'), 'download', 'pdf').code).toBe('download_failed');
    expect(toIngestStageError(new Error('dup key'), 'save', 'pdf').code).toBe('insert_failed');
    expect(toIngestStageError(new Error('missing'), 'verify', 'epub').code).toBe('verification_failed');
  });
});
