'use client';

import { useState } from 'react';
import { Bookmark as BookmarkIcon, Loader2, NotebookPen, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { formatRelativeTime } from '@/lib/utils';
import { cn } from '@/lib/utils';
import type { BookNote, Bookmark } from '@/types';

const NOTE_COLORS: { value: BookNote['color']; className: string }[] = [
  { value: 'yellow', className: 'bg-yellow-300' },
  { value: 'green', className: 'bg-green-400' },
  { value: 'blue', className: 'bg-blue-400' },
  { value: 'pink', className: 'bg-pink-400' },
];

interface AnnotationsPanelProps {
  bookmarks: Bookmark[];
  notes: BookNote[];
  onDeleteBookmark: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onAddNote: (content: string, color: BookNote['color']) => Promise<void>;
  onJump?: (target: { pageNumber?: number | null; cfi?: string | null }) => void;
}

/** Bookmarks + notes for the open book, with an inline note composer. */
export function AnnotationsPanel({
  bookmarks,
  notes,
  onDeleteBookmark,
  onDeleteNote,
  onAddNote,
  onJump,
}: AnnotationsPanelProps) {
  const [noteText, setNoteText] = useState('');
  const [noteColor, setNoteColor] = useState<BookNote['color']>('yellow');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!noteText.trim()) return;
    setSaving(true);
    await onAddNote(noteText.trim(), noteColor);
    setSaving(false);
    setNoteText('');
  };

  return (
    <div className="flex h-full flex-col" data-testid="annotations-panel">
      <div className="border-b px-4 py-3">
        <p className="text-sm font-semibold">Notes & bookmarks</p>
        <p className="text-xs text-muted-foreground">Anchored to the page or location you were at.</p>
      </div>

      <Tabs defaultValue="notes" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-4 mt-3">
          <TabsTrigger value="notes" className="flex-1">
            <NotebookPen className="h-3.5 w-3.5" /> Notes ({notes.length})
          </TabsTrigger>
          <TabsTrigger value="bookmarks" className="flex-1">
            <BookmarkIcon className="h-3.5 w-3.5" /> ({bookmarks.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="notes" className="mt-0 flex min-h-0 flex-1 flex-col px-4 pb-4">
          <div className="space-y-2 py-3">
            <Textarea
              rows={3}
              placeholder="Write a note about this page / location…"
              value={noteText}
              onChange={(event) => setNoteText(event.target.value)}
              data-testid="note-input"
            />
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                {NOTE_COLORS.map((color) => (
                  <button
                    key={color.value}
                    aria-label={`Note color ${color.value}`}
                    className={cn(
                      'h-5 w-5 rounded-full border border-black/10 transition-transform',
                      color.className,
                      noteColor === color.value && 'ring-2 ring-ring ring-offset-1'
                    )}
                    onClick={() => setNoteColor(color.value)}
                  />
                ))}
              </div>
              <Button size="sm" onClick={() => void save()} disabled={saving || !noteText.trim()} data-testid="note-save-button">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus />} Save note
              </Button>
            </div>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto thin-scroll pr-1">
            {notes.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No notes yet.</p>
            ) : (
              notes.map((note) => (
                <div key={note.id} className="group rounded-lg border bg-secondary/30 p-3" data-testid="note-item">
                  {note.highlight_text ? (
                    <p className="mb-1.5 border-l-2 border-primary pl-2 text-xs italic text-muted-foreground">
                      “{note.highlight_text}”
                    </p>
                  ) : null}
                  <p className="text-sm">{note.content}</p>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {note.location_label ?? (note.page_number ? `p. ${note.page_number}` : '')} · {formatRelativeTime(note.created_at)}
                    </span>
                    <span className="flex items-center gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      {onJump && (note.page_number || note.cfi) ? (
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          aria-label="Go to note location"
                          onClick={() => onJump({ pageNumber: note.page_number, cfi: note.cfi })}
                        >
                          <NotebookPen />
                        </Button>
                      ) : null}
                      <Button
                        size="icon-sm"
                        variant="ghost"
                        aria-label="Delete note"
                        className="text-destructive"
                        onClick={() => onDeleteNote(note.id)}
                      >
                        <Trash2 />
                      </Button>
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </TabsContent>

        <TabsContent value="bookmarks" className="mt-0 min-h-0 flex-1 space-y-2 overflow-y-auto thin-scroll px-4 pb-4">
          {bookmarks.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              No bookmarks yet — use the toolbar button to mark where you stopped.
            </p>
          ) : (
            bookmarks.map((bookmark) => (
              <div
                key={bookmark.id}
                className="group flex items-center justify-between rounded-lg border bg-secondary/30 px-3 py-2"
                data-testid="bookmark-item"
              >
                <button
                  className="min-w-0 flex-1 text-left"
                  onClick={() => onJump?.({ pageNumber: bookmark.page_number, cfi: bookmark.cfi })}
                >
                  <p className="truncate text-sm font-medium">{bookmark.label}</p>
                  <p className="text-xs text-muted-foreground">
                    {bookmark.page_number ? `p. ${bookmark.page_number}` : bookmark.chapter_title ?? ''} · {formatRelativeTime(bookmark.created_at)}
                  </p>
                </button>
                <Button
                  size="icon-sm"
                  variant="ghost"
                  aria-label="Delete bookmark"
                  className="text-destructive opacity-0 transition-opacity group-hover:opacity-100"
                  onClick={() => onDeleteBookmark(bookmark.id)}
                >
                  <Trash2 />
                </Button>
              </div>
            ))
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
