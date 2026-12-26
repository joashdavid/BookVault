'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import type { CollectionWithBooks } from '@/services/collections.service';

interface ManageBooksDialogProps {
  open: boolean;
  collection: CollectionWithBooks;
  books: { id: string; title: string; author: string | null }[];
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}

/** Assign or remove books — a book may belong to many collections. */
export function ManageBooksDialog({ open, collection, books, onOpenChange, onSaved }: ManageBooksDialogProps) {
  const initialIds = useMemo(
    () => new Set(collection.sample_books.map((book) => book.id).concat()),
    [collection]
  );
  const [selected, setSelected] = useState<Set<string>>(initialIds);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);

  // sample_books is capped at 5 — load the full membership on open.
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const response = await fetch(`/api/collections/${collection.id}/books`);
        const payload = await response.json();
        if (!response.ok || !active) return;
        setSelected(new Set(payload.data as string[]));
      } catch {
        // keep initial selection
      }
    })();
    return () => {
      active = false;
    };
  }, [collection.id]);

  const filtered = books.filter((book) =>
    query.trim() ? book.title.toLowerCase().includes(query.trim().toLowerCase()) : true
  );

  const toggle = (bookId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const addBookIds = [...selected].filter((id) => !initialIds.has(id));
      const removeBookIds = [...initialIds].filter((id) => !selected.has(id));
      const response = await fetch(`/api/collections/${collection.id}/books`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addBookIds, removeBookIds }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Update failed');
      toast.success('Collection updated');
      await onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="manage-books-dialog">
        <DialogHeader>
          <DialogTitle>Manage “{collection.name}”</DialogTitle>
          <DialogDescription>Pick every book that belongs in this collection.</DialogDescription>
        </DialogHeader>

        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Filter your books…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-8"
          />
        </div>

        <div className="max-h-72 space-y-1 overflow-y-auto thin-scroll rounded-lg border p-1" data-testid="manage-books-list">
          {filtered.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-muted-foreground">No books match.</p>
          ) : (
            filtered.map((book) => {
              const active = selected.has(book.id);
              return (
                <button
                  key={book.id}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm transition-colors',
                    active ? 'bg-primary/10 text-primary' : 'hover:bg-secondary'
                  )}
                  onClick={() => toggle(book.id)}
                >
                  <span className="min-w-0 truncate">
                    {book.title}
                    <span className="text-muted-foreground"> — {book.author ?? 'Unknown'}</span>
                  </span>
                  <span className={cn('h-4 w-4 shrink-0 rounded border', active ? 'border-primary bg-primary' : 'border-input')} />
                </button>
              );
            })
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving} data-testid="manage-books-save">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save membership
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
