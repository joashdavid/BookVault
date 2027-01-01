'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { CheckCircle2, CircleAlert, CloudUpload, Loader2 } from 'lucide-react';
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
import { FileDrop } from '@/components/shared/file-drop';
import { generatePdfCoverBlobFromFile } from '@/lib/books/pdf-cover';
import { cn } from '@/lib/utils';

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ACCEPT = '.pdf,.epub';

type UploadState = 'queued' | 'uploading' | 'registering' | 'done' | 'error';

interface UploadItem {
  id: string;
  fileName: string;
  size: number;
  state: UploadState;
  message?: string;
}

interface UploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  aiConfigured: boolean;
  onUploaded: () => void;
}

function guessMime(file: File): string {
  if (file.type === 'application/pdf' || file.type === 'application/epub+zip') return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.epub')) return 'application/epub+zip';
  return 'application/octet-stream';
}

/**
 * Generates the book cover from the PDF's first page (file is already in
 * memory — no extra download), stores it in the private `book-covers` bucket
 * and registers it on the book. Fire-and-forget: the upload result is never
 * affected; when it lands, `onDone` refreshes the shelf so the real cover
 * replaces the gradient placeholder within a second or two.
 */
async function attachGeneratedCover(
  bookId: string,
  file: File,
  uid: string,
  onDone: () => void
): Promise<void> {
  try {
    const blob = await generatePdfCoverBlobFromFile(file);
    if (!blob) return;

    const supabase = createClient();
    const coverPath = `${uid}/${bookId}/cover-${Date.now()}.jpg`;
    const { error: uploadError } = await supabase.storage
      .from('book-covers')
      .upload(coverPath, blob, { contentType: 'image/jpeg', upsert: true });
    if (uploadError) throw new Error(uploadError.message);

    const response = await fetch(`/api/books/${bookId}/cover`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coverPath }),
    });
    if (!response.ok) throw new Error('Cover registration failed');

    onDone();
  } catch (error) {
    // Cosmetic only — the backfill pass can still pick the book up later.
    console.warn('[covers] auto cover generation failed for', bookId, error);
  }
}

/**
 * Multi-file upload: files go directly from the browser to the private
 * `book-files` bucket (no server body limits), then a metadata record is
 * created via POST /api/books. If AI is configured and enabled, ingestion
 * starts in the background right after registration.
 */
export function UploadDialog({ open, onOpenChange, userId, aiConfigured, onUploaded }: UploadDialogProps) {
  const router = useRouter();
  const [items, setItems] = useState<UploadItem[]>([]);
  const [busy, setBusy] = useState(false);

  const setItemState = (id: string, patch: Partial<UploadItem>) => {
    setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const processFiles = async (files: File[]) => {
    const newItems: UploadItem[] = files.map((file) => ({
      id: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
      fileName: file.name,
      size: file.size,
      state: 'queued',
    }));
    setItems((current) => [...current, ...newItems]);
    setBusy(true);

    const supabase = createClient();
    const { data: userData } = await supabase.auth.getUser();
    const authUserId = userData.user?.id ?? userId;

    for (let index = 0; index < newItems.length; index += 1) {
      const item = newItems[index];
      const target = files[index];
      if (!target) {
        setItemState(item.id, { state: 'error', message: 'File missing' });
        continue;
      }

      try {
        if (target.size > MAX_FILE_SIZE) {
          throw new Error('Larger than the 50 MB limit');
        }
        const lower = target.name.toLowerCase();
        if (!lower.endsWith('.pdf') && !lower.endsWith('.epub')) {
          throw new Error('Only PDF and EPUB files are supported');
        }
        function sanitizeStorageFilename(filename: string): string {
  const replacements: Record<string, string> = {
    æ: 'ae',
    Æ: 'AE',
    œ: 'oe',
    Œ: 'OE',
    ø: 'o',
    Ø: 'O',
    ł: 'l',
    Ł: 'L',
    ß: 'ss',
    đ: 'd',
    Đ: 'D',
  };

  const extension = filename.match(/\.(pdf|epub)$/i)?.[0] ?? '';
  let baseName = filename.slice(0, filename.length - extension.length);

  baseName = baseName
    .replace(/[æÆœŒøØłŁßđĐ]/g, char => replacements[char] ?? char)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._ -]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 180);

  return `${baseName || 'book'}${extension}`;
}
        setItemState(item.id, { state: 'uploading' });
        const bookId = crypto.randomUUID();
        // const safeName = target.name.replace(/[/\\?%*:|"<>]/g, '-');
        const safeName = sanitizeStorageFilename(target.name);
        const storagePath = `${authUserId}/${bookId}/${safeName}`;

        const { error: uploadError } = await supabase.storage
          .from('book-files')
          .upload(storagePath, target, {
            contentType: guessMime(target),
            upsert: false,
          });
        if (uploadError) throw new Error(uploadError.message);

        setItemState(item.id, { state: 'registering' });
        const response = await fetch('/api/books', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            bookId,
            storagePath,
            fileName: target.name,
            fileSizeBytes: target.size,
            mimeType: guessMime(target),
          }),
        });
        const payload = await response.json();
        if (!response.ok) {
          throw new Error(payload?.error?.message ?? 'Registration failed');
        }

        if (payload.data?.autoIngest) {
          // Fire-and-forget: indexing runs while you keep working.
          void fetch('/api/ai/ingest', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ bookId }),
          });
        }

        if (guessMime(target) === 'application/pdf') {
          // Fire-and-forget: derive the cover from the PDF's first page.
          void attachGeneratedCover(bookId, target, authUserId, () => onUploaded());
        }

        setItemState(item.id, { state: 'done' });
        // Reflect each finished book immediately instead of waiting for the
        // whole batch, so the shelf count grows as files complete.
        onUploaded();
      } catch (error) {
        setItemState(item.id, {
          state: 'error',
          message: error instanceof Error ? error.message : 'Upload failed',
        });
      }
    }

    setBusy(false);
    const failed = newItems.filter((item) => item.state === 'error');
    if (failed.length === 0) {
      toast.success(`${newItems.length} ${newItems.length === 1 ? 'book' : 'books'} added to your library`);
    } else {
      toast.warning(`${newItems.length - failed.length} uploaded, ${failed.length} failed`);
    }
    onUploaded();
  };

  const reset = () => {
    setItems([]);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) {
          onOpenChange(next);
          if (!next) reset();
        }
      }}
    >
      <DialogContent className="max-w-lg" data-testid="upload-dialog">
        <DialogHeader>
          <DialogTitle>Upload books</DialogTitle>
          <DialogDescription>
            PDF and EPUB files are stored in your private cloud bucket. Metadata is extracted automatically.
          </DialogDescription>
        </DialogHeader>

        {items.length === 0 ? (
          <FileDrop
            accept={ACCEPT}
            multiple
            onFiles={(files) => void processFiles(files)}
            className="w-full"
          />
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto thin-scroll pr-1" data-testid="upload-queue">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg border bg-secondary/40 px-3 py-2"
              >
                <span className="shrink-0">
                  {item.state === 'done' ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : item.state === 'error' ? (
                    <CircleAlert className="h-4 w-4 text-destructive" />
                  ) : item.state === 'queued' ? (
                    <CloudUpload className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-primary" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.fileName}</p>
                  <p
                    className={cn(
                      'text-xs',
                      item.state === 'error' ? 'text-destructive' : 'text-muted-foreground'
                    )}
                  >
                    {item.state === 'error'
                      ? item.message
                      : item.state === 'done'
                        ? 'Added to library'
                        : item.state === 'uploading'
                          ? 'Uploading to private storage…'
                          : item.state === 'registering'
                            ? 'Extracting metadata…'
                            : 'Waiting…'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        <DialogFooter>
          {items.length > 0 && !busy ? (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button variant="secondary" onClick={reset}>
                Upload more
              </Button>
            </>
          ) : null}
          {busy ? (
            <Button disabled>
              <Loader2 className="h-4 w-4 animate-spin" /> Uploading…
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
