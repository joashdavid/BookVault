'use client';

import { useState } from 'react';
import { Check, Download, ExternalLink, Library, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { BookCover } from '@/components/shared/book-cover';
import { truncate } from '@/lib/utils';
import type { DiscoveredBook } from '@/types';

const SOURCE_LABEL: Record<DiscoveredBook['source'], string> = {
  google_books: 'Google Books',
  open_library: 'Open Library',
  gutenberg: 'Project Gutenberg',
};

interface DiscoveryResultCardProps {
  book: DiscoveredBook;
  imported: boolean;
  onImport: (book: DiscoveredBook) => Promise<{ ok: boolean; hasFile?: boolean; message?: string }>;
}

function ResultCover({ book }: { book: DiscoveredBook }) {
  const [failed, setFailed] = useState(false);
  if (book.cover_url && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={book.cover_url}
        alt={`Cover of ${book.title}`}
        loading="lazy"
        onError={() => setFailed(true)}
        className="aspect-[2/3] w-20 shrink-0 rounded-md object-cover shadow-book sm:w-24"
      />
    );
  }
  return (
    <div className="w-20 shrink-0 sm:w-24">
      <BookCover seed={`${book.source}${book.source_id}`} title={book.title} author={book.authors[0] ?? null} />
    </div>
  );
}

export function DiscoveryResultCard({ book, imported, onImport }: DiscoveryResultCardProps) {
  const [busy, setBusy] = useState(false);

  const doImport = async () => {
    setBusy(true);
    const result = await onImport(book);
    setBusy(false);
    if (result.ok) {
      toast.success(
        result.hasFile
          ? `“${book.title}” downloaded into your private storage`
          : `“${book.title}” metadata added — open it in My Library to attach a file`
      );
    } else {
      toast.error(result.message ?? 'Import failed');
    }
  };

  return (
    <div className="flex min-w-0 gap-3 rounded-xl border bg-card p-3 shadow-sm sm:gap-4 sm:p-4" data-testid="discover-result-card">
      <ResultCover book={book} />

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{book.title}</p>
            <p className="truncate text-xs text-muted-foreground">
              {book.authors.slice(0, 2).join(', ') || 'Unknown author'}
              {book.published_date ? ` · ${book.published_date}` : ''}
            </p>
          </div>
          <Badge variant={book.source === 'gutenberg' ? 'success' : 'muted'} className="shrink-0 text-[10px]">
            {SOURCE_LABEL[book.source]}
          </Badge>
        </div>

        {book.description ? (
          <p className="line-clamp-2 text-xs text-muted-foreground">{truncate(book.description, 180)}</p>
        ) : null}

        <p className="text-[11px] text-muted-foreground">
          {book.publisher ? `${book.publisher} · ` : ''}
          {book.page_count ? `${book.page_count} pages · ` : ''}
          {book.isbn ? `ISBN ${book.isbn}` : ''}
        </p>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {book.is_downloadable ? (
            <Button size="sm" onClick={() => void doImport()} disabled={busy || imported} data-testid="discover-download-button">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : imported ? <Check /> : <Download />}
              {imported ? 'In library' : 'Download & import'}
            </Button>
          ) : (
            <Button size="sm" variant="secondary" onClick={() => void doImport()} disabled={busy || imported} data-testid="discover-import-button">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : imported ? <Check /> : <Library />}
              {imported ? 'In library' : 'Import metadata'}
            </Button>
          )}

          {book.links.preview_url || book.links.web_url ? (
            <a href={book.links.preview_url ?? book.links.web_url} target="_blank" rel="noopener noreferrer">
              <Button size="sm" variant="ghost">
                <ExternalLink /> Preview
              </Button>
            </a>
          ) : null}

          {book.links.borrow_url ? (
            <a href={book.links.borrow_url} target="_blank" rel="noopener noreferrer">
              <Button size="sm" variant="ghost">
                <ExternalLink /> Borrow
              </Button>
            </a>
          ) : null}

          {!book.ebook_available && book.source !== 'gutenberg' ? (
            <span className="text-[11px] text-muted-foreground">No ebook available — see library copies on the source site</span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
