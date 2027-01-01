'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Bookmark as BookmarkIcon, NotebookPen, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { formatRelativeTime } from '@/lib/utils';
import type { BookmarkWithBook } from '@/services/bookmarks.service';
import type { NoteWithBook } from '@/services/notes.service';

interface BookmarksViewProps {
  initialBookmarks: BookmarkWithBook[];
  initialNotes: NoteWithBook[];
}

/** Global bookmarks + notes across the whole library, with search. */
export function BookmarksView({ initialBookmarks, initialNotes }: BookmarksViewProps) {
  const [bookmarks, setBookmarks] = useState(initialBookmarks);
  const [notes, setNotes] = useState(initialNotes);
  const [query, setQuery] = useState('');

  const filteredBookmarks = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return bookmarks;
    return bookmarks.filter(
      (bookmark) =>
        bookmark.label.toLowerCase().includes(term) ||
        (bookmark.chapter_title ?? '').toLowerCase().includes(term) ||
        (bookmark.book?.title ?? '').toLowerCase().includes(term)
    );
  }, [bookmarks, query]);

  const filteredNotes = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return notes;
    return notes.filter(
      (note) =>
        note.content.toLowerCase().includes(term) ||
        (note.highlight_text ?? '').toLowerCase().includes(term) ||
        (note.book?.title ?? '').toLowerCase().includes(term)
    );
  }, [notes, query]);

  const deleteBookmark = async (id: string) => {
    try {
      const response = await fetch(`/api/bookmarks/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Delete failed');
      setBookmarks((current) => current.filter((bookmark) => bookmark.id !== id));
      toast.success('Bookmark deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    }
  };

  const deleteNote = async (id: string) => {
    try {
      const response = await fetch(`/api/notes/${id}`, { method: 'DELETE' });
      if (!response.ok) throw new Error('Delete failed');
      setNotes((current) => current.filter((note) => note.id !== id));
      toast.success('Note deleted');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bookmarks & Notes"
        description="Everything you marked or wrote, across every book."
        actions={
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search bookmarks and notes…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="w-64 pl-8"
              data-testid="global-notes-search"
            />
          </div>
        }
      />

      <Tabs defaultValue="notes">
        <TabsList>
          <TabsTrigger value="notes">
            <NotebookPen className="h-3.5 w-3.5" /> Notes ({filteredNotes.length})
          </TabsTrigger>
          <TabsTrigger value="bookmarks">
            <BookmarkIcon className="h-3.5 w-3.5" /> Bookmarks ({filteredBookmarks.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="notes" className="mt-4">
          {filteredNotes.length === 0 ? (
            <EmptyState
              icon={NotebookPen}
              title={query ? 'No notes match your search' : 'No notes yet'}
              description={
                query
                  ? 'Try a different word, or clear the search.'
                  : 'Highlight a passage or write a note while reading — it will be collected here with its book and location.'
              }
              action={query ? undefined : { label: 'Open the library', href: '/library' }}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="notes-list">
              {filteredNotes.map((note) => (
                <div key={note.id} className="group min-w-0 rounded-xl border bg-card p-4 shadow-sm">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <Link href={`/library/${note.book_id}`} className="min-w-0 truncate text-sm font-semibold hover:underline">
                      {note.book?.title ?? 'Unknown book'}
                    </Link>
                    <span className="flex items-center gap-1">
                      <span className="text-xs text-muted-foreground">
                        {note.location_label ?? (note.page_number ? `p. ${note.page_number}` : '')}
                      </span>
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete note"
                        className="text-destructive opacity-0 transition-opacity group-hover:opacity-100"
                        onClick={() => void deleteNote(note.id)}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  </div>
                  {note.highlight_text ? (
                    <p className="mb-1.5 border-l-2 border-primary pl-2 text-xs italic text-muted-foreground">
                      “{note.highlight_text}”
                    </p>
                  ) : null}
                  <p className="text-sm">{note.content}</p>
                  <p className="mt-2 text-xs text-muted-foreground">{formatRelativeTime(note.created_at)}</p>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="bookmarks" className="mt-4">
          {filteredBookmarks.length === 0 ? (
            <EmptyState
              icon={BookmarkIcon}
              title={query ? 'No bookmarks match your search' : 'No bookmarks yet'}
              description={
                query
                  ? 'Try a different word, or clear the search.'
                  : 'Place bookmarks from any reader toolbar — they will show up here.'
              }
              action={query ? undefined : { label: 'Open the library', href: '/library' }}
            />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2" data-testid="bookmarks-list">
              {filteredBookmarks.map((bookmark) => (
                <div key={bookmark.id} className="group min-w-0 rounded-xl border bg-card p-4 shadow-sm">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={`/library/${bookmark.book_id}`} className="min-w-0 truncate text-sm font-semibold hover:underline">
                      {bookmark.book?.title ?? 'Unknown book'}
                    </Link>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label="Delete bookmark"
                      className="text-destructive opacity-0 transition-opacity group-hover:opacity-100"
                      onClick={() => void deleteBookmark(bookmark.id)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                  <p className="mt-1 truncate text-sm">{bookmark.label}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {bookmark.page_number ? `p. ${bookmark.page_number}` : bookmark.chapter_title ?? ''} ·{' '}
                    {formatRelativeTime(bookmark.created_at)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
