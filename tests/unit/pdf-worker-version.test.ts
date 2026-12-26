import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * Guards against the exact production bug: the PDF.js API and worker drifting
 * to different versions (API from react-pdf's nested pdfjs-dist, worker from
 * the hoisted one). package.json overrides pins one version tree-wide; this
 * test fails the build if public/ ever holds a worker of another version.
 */
describe('pdf.js worker version', () => {
  it('public worker matches the installed pdfjs-dist version exactly', () => {
    const pkg = JSON.parse(readFileSync('node_modules/pdfjs-dist/package.json', 'utf8'));
    expect(pkg.version).toBe('4.4.168'); // the version react-pdf 9.1.1 is built against

    expect(
      existsSync('public/pdf.worker.min.mjs'),
      'worker missing — run node scripts/copy-pdf-worker.mjs (npm install does it automatically)'
    ).toBe(true);

    const worker = readFileSync('public/pdf.worker.min.mjs', 'utf8');
    expect(worker).toContain(pkg.version);
  });
});
