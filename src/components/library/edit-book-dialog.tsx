'use client';

import { useState, type FormEvent } from 'react';
import { ImagePlus, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { createClient } from '@/lib/supabase/client';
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
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const MAX_COVER_BYTES = 5 * 1024 * 1024;

export interface EditableBook {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
}

interface EditBookDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  book: EditableBook;
  onSaved: () => void;
}

/** Edit core metadata and attach a cover image. */
export function EditBookDialog({ open, onOpenChange, book, onSaved }: EditBookDialogProps) {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author ?? '');
  const [category, setCategory] = useState(book.category ?? '');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Title is required.');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`/api/books/${book.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim(),
          author: author.trim() || null,
          category: category.trim() || null,
          ...(description.trim() ? { description: description.trim() } : {}),
        }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Save failed');
      toast.success('Book updated');
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const uploadCover = async (file: File) => {
    if (file.size > MAX_COVER_BYTES) {
      toast.error('Cover must be smaller than 5 MB.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      toast.error('Covers must be an image (JPG, PNG or WebP).');
      return;
    }
    setCoverBusy(true);
    try {
      const supabase = createClient();
      const { data: userData } = await supabase.auth.getUser();
      const uid = userData.user?.id;
      if (!uid) throw new Error('Not signed in');

      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const coverPath = `${uid}/${book.id}/cover-${Date.now()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from('book-covers')
        .upload(coverPath, file, { contentType: file.type, upsert: true });
      if (uploadError) throw new Error(uploadError.message);

      const response = await fetch(`/api/books/${book.id}/cover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ coverPath }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Cover update failed');

      toast.success('Cover updated');
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Cover upload failed');
    } finally {
      setCoverBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="edit-book-dialog">
        <DialogHeader>
          <DialogTitle>Edit book</DialogTitle>
          <DialogDescription>Metadata is used in search, filters and AI answers.</DialogDescription>
        </DialogHeader>

        <form onSubmit={save} className="space-y-4" data-testid="edit-book-form">
          <div className="space-y-1.5">
            <Label htmlFor="edit-title">Title</Label>
            <Input
              id="edit-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
              data-testid="edit-title-input"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-author">Author</Label>
              <Input
                id="edit-author"
                value={author}
                onChange={(event) => setAuthor(event.target.value)}
                placeholder="Unknown"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-category">Category</Label>
              <Input
                id="edit-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="Fiction, Philosophy…"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="edit-description">Description</Label>
            <Textarea
              id="edit-description"
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional — a line or two about the book"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Cover image</Label>
            <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-dashed px-3 py-3 text-sm text-muted-foreground transition-colors hover:bg-secondary/60">
              {coverBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="h-4 w-4" />
              )}
              <span>{coverBusy ? 'Uploading cover…' : 'Click to choose a JPG / PNG / WebP (≤ 5 MB)'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void uploadCover(file);
                }}
              />
            </label>
          </div>

          {error ? (
            <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} data-testid="edit-book-save">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
