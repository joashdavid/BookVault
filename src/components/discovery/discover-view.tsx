'use client';

import { useState } from 'react';
import { Compass, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { DiscoveryResultCard } from '@/components/discovery/result-card';
import type { DiscoverySource } from '@/types';
import type { DiscoveredBook } from '@/types';

interface DiscoverViewProps {
  aiConfigured: boolean;
}

type SourceFilter = 'all' | DiscoverySource;

export function DiscoverView({ aiConfigured }: DiscoverViewProps) {
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<SourceFilter>('all');
  const [results, setResults] = useState<DiscoveredBook[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [importedIds, setImportedIds] = useState<Set<string>>(new Set());

  const runSearch = async () => {
    const term = query.trim();
    if (!term) return;
    setLoading(true);
    setSearched(true);
    try {
      const response = await fetch(`/api/discover?q=${encodeURIComponent(term)}&source=${source}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Search failed');
      setResults(payload.data.results ?? []);
      setWarnings(payload.data.warnings ?? []);
    } catch (error) {
      setResults([]);
      setWarnings([error instanceof Error ? error.message : 'Search failed']);
    } finally {
      setLoading(false);
    }
  };

  const importBook = async (book: DiscoveredBook) => {
    try {
      const response = await fetch('/api/discover/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: book.source, sourceId: book.source_id }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Import failed');
      const { hasFile, title } = payload.data as { hasFile: boolean; title: string };
      setImportedIds((current) => new Set(current).add(`${book.source}:${book.source_id}`));
      if (hasFile) {
        window.dispatchEvent(
          new CustomEvent('bookvault:imported', { detail: { title, message: 'Downloaded and added to your library' } })
        );
      }
      return { ok: true as const, hasFile };
    } catch (error) {
      return { ok: false as const, message: error instanceof Error ? error.message : 'Import failed' };
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Discover Books"
        description="Search Google Books, Open Library and Project Gutenberg. Public-domain books can be imported with their files; everything else links to legitimate previews, libraries and purchase sources."
      />

      {/* Mobile: input gets its own row and the catalogue select flexes so
          the Search button always stays on-screen instead of overflowing. */}
      <div className="flex flex-wrap items-center gap-2" data-testid="discover-search">
        <div className="relative min-w-0 flex-1 basis-full sm:basis-48 sm:max-w-md">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Title, author or ISBN…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void runSearch();
            }}
            className="pl-8"
            data-testid="discover-search-input"
          />
        </div>
        <Select value={source} onValueChange={(value) => setSource(value as SourceFilter)}>
          <SelectTrigger
            className="min-w-0 flex-1 sm:w-[190px] sm:flex-none"
            aria-label="Catalogue"
            data-testid="discover-source"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All catalogues</SelectItem>
            <SelectItem value="google_books">Google Books</SelectItem>
            <SelectItem value="open_library">Open Library</SelectItem>
            <SelectItem value="gutenberg">Project Gutenberg</SelectItem>
          </SelectContent>
        </Select>
        <Button onClick={() => void runSearch()} disabled={loading || !query.trim()} data-testid="discover-search-button">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Search
        </Button>
      </div>

      {warnings.length > 0 ? (
        <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
          {warnings.join(' ')}
        </p>
      ) : null}

      {!searched ? (
        <EmptyState
          icon={Compass}
          title="Find your next read"
          description="Try an author (“Jane Austen”), a title (“Meditations”), or paste an ISBN. Results come straight from the official catalogues."
        />
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="discover-loading">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-44 animate-pulse rounded-xl border bg-card" />
          ))}
        </div>
      ) : results.length === 0 ? (
        <EmptyState
          icon={Compass}
          title={`No books found for “${query}”`}
          description="Try another query, or a different catalogue — coverage varies by source."
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="discover-results">
          {results.map((book) => (
            <DiscoveryResultCard
              key={`${book.source}:${book.source_id}`}
              book={book}
              imported={importedIds.has(`${book.source}:${book.source_id}`)}
              onImport={importBook}
            />
          ))}
        </div>
      )}
    </div>
  );
}
