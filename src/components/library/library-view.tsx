'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Library as LibraryIcon, Loader2, PlusCircle, Search } from 'lucide-react';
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
import { Skeleton } from '@/components/ui/skeleton';
import { BookCard, type BookCardItem } from '@/components/library/book-card';
import { UploadDialog } from '@/components/library/upload-dialog';
import { EditBookDialog } from '@/components/library/edit-book-dialog';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { useDebounce } from '@/hooks/use-debounce';
import { useCoverBackfill } from '@/hooks/use-cover-backfill';
import { toast } from 'sonner';
import type { BookFormat } from '@/types';

interface LibraryViewProps {
  initialBooks: BookCardItem[];
  initialTotal: number;
  genres: string[];
  aiConfigured: boolean;
  userId: string;
}

type StatusFilter = 'all' | 'not_started' | 'reading' | 'completed';
type SortOption = 'recent' | 'title' | 'author';

const LIBRARY_PAGE_SIZE = 60;

export function LibraryView({ initialBooks, initialTotal, genres, aiConfigured, userId }: LibraryViewProps) {
  const router = useRouter();
  const [books, setBooks] = useState<BookCardItem[]>(initialBooks);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [firstLoad, setFirstLoad] = useState(true);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [format, setFormat] = useState<'all' | BookFormat>('all');
  const [genre, setGenre] = useState<string>('all');
  const [sort, setSort] = useState<SortOption>('recent');

  const [uploadOpen, setUploadOpen] = useState(false);
  const [editing, setEditing] = useState<BookCardItem | null>(null);
  const [deleting, setDeleting] = useState<BookCardItem | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const debouncedQuery = useDebounce(query, 350);

  const refetch = useCallback(
    async (options: { offset?: number; append?: boolean } = {}) => {
      const { offset = 0, append = false } = options;
      if (append) setLoadingMore(true);
      else setLoading(true);
      try {
        const params = new URLSearchParams();
        if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());
        if (status !== 'all') params.set('status', status);
        if (format !== 'all') params.set('format', format);
        if (genre !== 'all') params.set('genre', genre);
        params.set('sort', sort);
        params.set('limit', String(LIBRARY_PAGE_SIZE));
        params.set('offset', String(offset));
        const response = await fetch(`/api/books?${params.toString()}`);
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload?.error?.message ?? 'Could not load your library');
        }
        const page: BookCardItem[] = payload.data?.books ?? [];
        setTotal(payload.data?.total ?? page.length);
        setBooks((current) => {
          if (!append) return page;
          // Append-only: filter out ids we already hold so an offset drift
          // (e.g. a book added while paginating) can never duplicate a card.
          const known = new Set(current.map((book) => book.id));
          const fresh = page.filter((book) => !known.has(book.id));
          return [...current, ...fresh];
        });
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Could not load your library');
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [debouncedQuery, status, format, genre, sort]
  );

  useEffect(() => {
    if (firstLoad) {
      setFirstLoad(false);
      return;
    }
    void refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, status, format, genre, sort]);

  // Existing PDF books still missing a cover: the backfill renders page 1 of
  // each in the background. Each finished cover is patched into the local
  // list in place — the BookCard's useSignedCover picks up the new
  // `cover_path` and loads the image on its own. This callback must NOT
  // refetch the list: a full refetch replaces `books` with the first page
  // only, which silently reset any Load More pagination back to 60 books
  // every time a background cover finished.
  const coverJobIds = useMemo(
    () =>
      books
        .filter((book) => !book.cover_path && book.formats.includes('pdf'))
        .map((book) => book.id),
    [books]
  );
  useCoverBackfill(
    coverJobIds,
    useCallback((bookId: string, coverPath: string) => {
      setBooks((current) =>
        current.map((book) =>
          book.id === bookId ? { ...book, cover_path: coverPath } : book
        )
      );
    }, [])
  );

  const hasFilters = useMemo(
    () =>
      Boolean(debouncedQuery.trim()) ||
      status !== 'all' ||
      format !== 'all' ||
      genre !== 'all',
    [debouncedQuery, status, format, genre]
  );

  const confirmDelete = async () => {
    if (!deleting) return;
    setDeleteLoading(true);
    try {
      const response = await fetch(`/api/books/${deleting.id}`, { method: 'DELETE' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Delete failed');
      setBooks((current) => current.filter((book) => book.id !== deleting.id));
      setTotal((current) => Math.max(0, current - 1));
      toast.success(`“${deleting.title}” deleted`);
      setDeleting(null);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="My Library"
        description={`${total} ${total === 1 ? 'book' : 'books'} on your shelf`}
        actions={
          <Button onClick={() => setUploadOpen(true)} data-testid="upload-button">
            <PlusCircle /> Upload books
          </Button>
        }
      />

      <div className="flex flex-wrap items-center gap-2" data-testid="library-filters">
        <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search title or author…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-8"
            data-testid="library-search-input"
          />
        </div>

        <Select value={status} onValueChange={(value) => setStatus(value as StatusFilter)}>
          <SelectTrigger className="w-[140px]" aria-label="Filter by status" data-testid="filter-status">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="reading">Reading</SelectItem>
            <SelectItem value="completed">Completed</SelectItem>
            <SelectItem value="not_started">Not started</SelectItem>
          </SelectContent>
        </Select>

        <Select value={format} onValueChange={(value) => setFormat(value as 'all' | BookFormat)}>
          <SelectTrigger className="w-[120px]" aria-label="Filter by format" data-testid="filter-format">
            <SelectValue placeholder="Format" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All formats</SelectItem>
            <SelectItem value="pdf">PDF</SelectItem>
            <SelectItem value="epub">EPUB</SelectItem>
          </SelectContent>
        </Select>

        <Select value={genre} onValueChange={setGenre}>
          <SelectTrigger className="w-[150px]" aria-label="Filter by genre" data-testid="filter-genre">
            <SelectValue placeholder="Genre" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All genres</SelectItem>
            {genres.map((genreName) => (
              <SelectItem key={genreName} value={genreName}>
                {genreName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={sort} onValueChange={(value) => setSort(value as SortOption)}>
          <SelectTrigger className="w-[160px]" aria-label="Sort books" data-testid="sort-books">
            <SelectValue placeholder="Sort" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">Recently added</SelectItem>
            <SelectItem value="title">Title</SelectItem>
            <SelectItem value="author">Author</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading && books.length === 0 ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" data-testid="library-skeleton">
          {Array.from({ length: 10 }).map((_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="aspect-[2/3] w-full" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : books.length === 0 ? (
        hasFilters ? (
          <EmptyState
            icon={LibraryIcon}
            title="No books match those filters"
            description="Try a different search term, or clear the filters to see everything."
            action={{ label: 'Clear filters', onClick: () => {
              setQuery('');
              setStatus('all');
              setFormat('all');
              setGenre('all');
            } }}
          />
        ) : (
          <EmptyState
            icon={LibraryIcon}
            title="Your library is empty"
            description="Upload PDF or EPUB files, or import public-domain classics from the Discover page. Everything stays in your private storage."
            action={{ label: 'Upload books', onClick: () => setUploadOpen(true) }}
          />
        )
      ) : (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
          data-testid="book-grid"
        >
          {books.map((book) => (
            <BookCard
              key={book.id}
              book={book}
              onEdit={() => setEditing(book)}
              onDelete={() => setDeleting(book)}
            />
          ))}
        </div>
      )}

      {books.length < total ? (
        <div className="flex justify-center">
          <Button
            variant="outline"
            onClick={() => void refetch({ offset: books.length, append: true })}
            disabled={loadingMore}
            data-testid="library-load-more"
          >
            {loadingMore ? <Loader2 className="animate-spin" /> : null}
            Load more ({total - books.length} remaining)
          </Button>
        </div>
      ) : null}

      <UploadDialog
        open={uploadOpen}
        onOpenChange={setUploadOpen}
        userId={userId}
        aiConfigured={aiConfigured}
        onUploaded={() => {
          void refetch();
          router.refresh();
        }}
      />

      {editing ? (
        <EditBookDialog
          open
          onOpenChange={(open) => !open && setEditing(null)}
          book={{
            id: editing.id,
            title: editing.title,
            author: editing.author,
            category: editing.category,
          }}
          onSaved={() => {
            void refetch();
            router.refresh();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this book?"
        description={`“${deleting?.title ?? ''}” and its files, notes, bookmarks and progress will be permanently removed.`}
        confirmLabel="Delete book"
        loading={deleteLoading}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
