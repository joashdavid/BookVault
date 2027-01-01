'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Layers, Loader2, MoreVertical, Pencil, Plus, Star, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { AutoBookCover } from '@/components/shared/auto-book-cover';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { CollectionDialog } from '@/components/collections/collection-dialog';
import { ManageBooksDialog } from '@/components/collections/manage-books-dialog';
import type { CollectionWithBooks } from '@/services/collections.service';

interface CollectionsViewProps {
  initialCollections: CollectionWithBooks[];
  books: { id: string; title: string; author: string | null }[];
}

type DialogState =
  | { kind: 'none' }
  | { kind: 'create' }
  | { kind: 'edit'; collection: CollectionWithBooks }
  | { kind: 'manage'; collection: CollectionWithBooks }
  | { kind: 'delete'; collection: CollectionWithBooks };

export function CollectionsView({ initialCollections, books }: CollectionsViewProps) {
  const router = useRouter();
  const [collections, setCollections] = useState(initialCollections);
  const [dialog, setDialog] = useState<DialogState>({ kind: 'none' });
  const [busy, setBusy] = useState(false);

  const toggleFavorite = async (collection: CollectionWithBooks) => {
    try {
      const response = await fetch(`/api/collections/${collection.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isFavorite: !collection.is_favorite }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Update failed');
      setCollections((current) =>
        current
          .map((item) => (item.id === collection.id ? { ...item, is_favorite: !item.is_favorite } : item))
          .sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite) || a.name.localeCompare(b.name))
      );
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Update failed');
    }
  };

  const confirmDelete = async () => {
    if (dialog.kind !== 'delete') return;
    setBusy(true);
    try {
      const response = await fetch(`/api/collections/${dialog.collection.id}`, { method: 'DELETE' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Delete failed');
      setCollections((current) => current.filter((item) => item.id !== dialog.collection.id));
      toast.success('Collection deleted');
      setDialog({ kind: 'none' });
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const reload = async () => {
    const response = await fetch('/api/collections');
    const payload = await response.json();
    if (response.ok) setCollections(payload.data);
    router.refresh();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Collections"
        description="Group books across genres — a book can live in as many collections as you like."
        actions={
          <Button onClick={() => setDialog({ kind: 'create' })} data-testid="collection-create-button">
            <Plus /> New collection
          </Button>
        }
      />

      {collections.length === 0 ? (
        <EmptyState
          icon={Layers}
          title="No collections yet"
          description="Create collections like Psychology, Self-development, Technology, Business, Philosophy or Fiction."
          action={{ label: 'Create your first collection', onClick: () => setDialog({ kind: 'create' }) }}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" data-testid="collections-grid">
          {collections.map((collection) => (
            <div key={collection.id} className="group min-w-0 rounded-xl border bg-card p-4 shadow-sm" data-testid="collection-card">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate font-semibold">{collection.name}</p>
                    {collection.is_favorite ? (
                      <Star className="h-3.5 w-3.5 shrink-0 fill-amber-400 text-amber-400" />
                    ) : null}
                  </div>
                  {collection.description ? (
                    <p className="mt-0.5 line-clamp-1 text-sm text-muted-foreground">{collection.description}</p>
                  ) : null}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${collection.name}`} data-testid="collection-actions">
                      <MoreVertical />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => setDialog({ kind: 'manage', collection })}>
                      <Users /> Manage books
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => setDialog({ kind: 'edit', collection })}>
                      <Pencil /> Edit
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void toggleFavorite(collection)}>
                      <Star /> {collection.is_favorite ? 'Unfavourite' : 'Favourite'}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-destructive" onClick={() => setDialog({ kind: 'delete', collection })}>
                      <Trash2 /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="mt-3 flex min-h-[72px] items-end gap-1.5">
                {collection.sample_books.length > 0 ? (
                  collection.sample_books.map((book) => (
                    <div key={book.id} className="w-12">
                      <AutoBookCover bookId={book.id} coverPath={book.cover_path} seed={book.id} title={book.title} className="shadow-sm" />
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground">Empty — add books via “Manage books”.</p>
                )}
              </div>

              <div className="mt-3 flex items-center justify-between">
                <Badge variant="muted">{collection.book_count} books</Badge>
                <Button size="sm" variant="secondary" onClick={() => setDialog({ kind: 'manage', collection })}>
                  Manage books
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {dialog.kind === 'create' || dialog.kind === 'edit' ? (
        <CollectionDialog
          open
          collection={dialog.kind === 'edit' ? dialog.collection : null}
          onOpenChange={(open) => !open && setDialog({ kind: 'none' })}
          onSaved={async () => {
            await reload();
            setDialog({ kind: 'none' });
          }}
        />
      ) : null}

      {dialog.kind === 'manage' ? (
        <ManageBooksDialog
          open
          collection={dialog.collection}
          books={books}
          onOpenChange={(open) => !open && setDialog({ kind: 'none' })}
          onSaved={async () => {
            await reload();
            setDialog({ kind: 'none' });
          }}
        />
      ) : null}

      <ConfirmDialog
        open={dialog.kind === 'delete'}
        onOpenChange={(open) => !open && setDialog({ kind: 'none' })}
        title="Delete collection?"
        description={`“${dialog.kind === 'delete' ? dialog.collection.name : ''}” will be removed. Books stay in your library.`}
        confirmLabel="Delete collection"
        loading={busy}
        onConfirm={() => void confirmDelete()}
      />

      {busy ? (
        <div className="fixed bottom-4 right-4 flex items-center gap-2 rounded-lg border bg-card px-3 py-2 shadow-lg">
          <Loader2 className="h-4 w-4 animate-spin" /> Working…
        </div>
      ) : null}
    </div>
  );
}
