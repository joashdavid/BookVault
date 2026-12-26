import { afterEach, describe, expect, it } from 'vitest';
import { chunkPdfPages, chunkPlainText, getChunkConfig } from '@/lib/ai/chunking';

afterEach(() => {
  delete process.env.INGEST_CHUNK_SIZE;
  delete process.env.INGEST_CHUNK_OVERLAP;
});

describe('getChunkConfig', () => {
  it('defaults to 1200 chars / 150 overlap', () => {
    expect(getChunkConfig()).toEqual({ targetChars: 1200, overlapChars: 150 });
  });

  it('reads env overrides', () => {
    process.env.INGEST_CHUNK_SIZE = '800';
    process.env.INGEST_CHUNK_OVERLAP = '100';
    expect(getChunkConfig()).toEqual({ targetChars: 800, overlapChars: 100 });
  });

  it('falls back to defaults on invalid values', () => {
    process.env.INGEST_CHUNK_SIZE = '50'; // below the 200 minimum
    process.env.INGEST_CHUNK_OVERLAP = '9999'; // above the size/2 maximum
    expect(getChunkConfig()).toEqual({ targetChars: 1200, overlapChars: 150 });
  });
});

describe('ingestion chunking', () => {
  it('keeps PDF page numbers on every chunk of a page', () => {
    const chunks = chunkPdfPages([{ page: 3, text: 'One meaningful sentence. '.repeat(40) }]);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((c) => c.pageNumber === 3)).toBe(true);
  });

  it('respects the configured size and overlaps for continuity', () => {
    process.env.INGEST_CHUNK_SIZE = '400';
    process.env.INGEST_CHUNK_OVERLAP = '60';
    const text = 'This is a sentence about books. '.repeat(80);
    const chunks = chunkPlainText(text);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.content.length).toBeLessThanOrEqual(420);
    }
    expect(chunks[1].content.startsWith(chunks[0].content.slice(-60).trim())).toBe(true);
  });

  it('produces nothing for blank text', () => {
    expect(chunkPlainText('   ')).toEqual([]);
  });
});
