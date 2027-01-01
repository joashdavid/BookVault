'use client';

import { useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { generatePdfCoverBlobFromFile } from '@/lib/books/pdf-cover';

/**
 * QA HARNESS — development-only cover generation bench (no backend needed).
 *
 * Exercises the real production pipeline (`lib/books/pdf-cover.ts`: pdfjs
 * worker → canvas → JPEG blob) against the bundled 220-page stress fixture,
 * so the first-page rendering can be verified in a real browser without a
 * Supabase backend. Not linked from navigation; production pages are
 * unaffected.
 */
export default function CoverDevPage() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; bytes: number; ms: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch('/test-fixtures/stress-220.pdf');
      if (!response.ok) throw new Error(`fixture download failed (${response.status})`);
      const buffer = await response.arrayBuffer();
      const file = new File([buffer], 'stress-220.pdf', { type: 'application/pdf' });

      const started = performance.now();
      const blob = await generatePdfCoverBlobFromFile(file);
      const ms = Math.round(performance.now() - started);
      if (!blob) throw new Error('cover generation returned null');

      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      setResult({ url, bytes: blob.size, ms });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'cover generation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh bg-background p-6">
      <header className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight">Cover generation QA bench</h1>
        <p className="text-sm text-muted-foreground">
          Renders page 1 of the stress fixture with the production pipeline.
        </p>
      </header>

      <Button onClick={() => void run()} disabled={busy} data-testid="cover-generate">
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Generating…
          </>
        ) : (
          'Generate cover from fixture'
        )}
      </Button>

      {error ? (
        <p className="mt-4 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert" data-testid="cover-error">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="mt-6 space-y-3" data-testid="cover-result">
          <p className="text-sm text-muted-foreground" data-testid="cover-stats">
            JPEG · {result.bytes.toLocaleString()} bytes · {result.ms} ms
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={result.url}
            alt="Generated PDF cover"
            data-testid="cover-image"
            className="w-48 rounded-md shadow-book"
          />
        </div>
      ) : null}
    </div>
  );
}
