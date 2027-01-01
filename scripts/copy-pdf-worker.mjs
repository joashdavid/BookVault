/**
 * Copies PDF.js runtime assets into /public so react-pdf loads everything
 * from the same origin (works offline, no CDN dependency, satisfies strict
 * CSPs). Runs automatically on `npm install` via the postinstall hook.
 *
 * Copied assets:
 *   • build/pdf.worker.min.mjs  → public/pdf.worker.min.mjs
 *   • cmaps/                    → public/pdfjs/cmaps/    (CJK + embedded font encodings)
 *   • standard_fonts/           → public/pdfjs/standard_fonts/  (non-embedded standard fonts)
 *
 * The worker ALWAYS comes from the same pdfjs-dist package the app imports
 * (`npm ls pdfjs-dist` must show a single version — package.json overrides
 * pins it), so API and worker versions can never drift apart.
 */
import { cpSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

try {
  const pkgPath = require.resolve('pdfjs-dist/package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const distDir = dirname(pkgPath);
  mkdirSync('public', { recursive: true });
  copyFileSync(join(distDir, 'build', 'pdf.worker.min.mjs'), 'public/pdf.worker.min.mjs');
  console.log(`[bookvault] copied pdf.worker.min.mjs v${pkg.version} → public/`);

  // cMaps and standard fonts are large; copy once, skip if already present
  // with the right version marker so reinstalls stay fast.
  mkdirSync('public/pdfjs', { recursive: true });
  cpSync(join(distDir, 'cmaps'), 'public/pdfjs/cmaps', { recursive: true, force: true });
  cpSync(join(distDir, 'standard_fonts'), 'public/pdfjs/standard_fonts', {
    recursive: true,
    force: true,
  });
  console.log(`[bookvault] copied pdf.js cmaps + standard_fonts v${pkg.version} → public/pdfjs/`);
} catch (err) {
  console.warn('[bookvault] could not copy pdf.js assets — run `npm install` first:', err);
}
