/**
 * Copies the PDF.js worker into /public so react-pdf can load it from the
 * same origin (works offline, no CDN dependency, satisfies strict CSPs).
 * Runs automatically on `npm install` via the postinstall hook.
 *
 * The worker ALWAYS comes from the same pdfjs-dist package the app imports
 * (`npm ls pdfjs-dist` must show a single version — package.json overrides
 * pins it), so API and worker versions can never drift apart.
 */
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

try {
  const pkgPath = require.resolve('pdfjs-dist/package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const workerPath = join(dirname(pkgPath), 'build', 'pdf.worker.min.mjs');
  mkdirSync('public', { recursive: true });
  copyFileSync(workerPath, 'public/pdf.worker.min.mjs');
  console.log(`[bookvault] copied pdf.worker.min.mjs v${pkg.version} → public/`);
} catch (err) {
  console.warn('[bookvault] could not copy pdf.js worker — run `npm install` first:', err);
}
