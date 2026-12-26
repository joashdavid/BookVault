'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Download,
  FileText,
  Loader2,
  Pencil,
  PlayCircle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { ConfirmDialog } from '@/components/shared/confirm-dialog';
import { EditBookDialog } from '@/components/library/edit-book-dialog';
import type { BookFile, IngestionJob } from '@/types';

interface BookDetailActionsProps {
  book: { id: string; title: string; author: string | null; category: string | null; description: string | null };
  files: BookFile[];
  ingestion: IngestionJob | null;
  chunkCount: number;
}

type IngestState = 'idle' | 'running' | 'completed' | 'failed';

/**
 * Read / edit / delete / download + AI indexing with live job polling.
 */
export function BookDetailActions({ book, files, ingestion, chunkCount }: BookDetailActionsProps) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const initialStatus = ingestion?.status ?? 'not_started';
  const [ingestState, setIngestState] = useState<IngestState>(
    initialStatus === 'processing' || initialStatus === 'pending'
      ? 'running'
      : initialStatus === 'completed'
        ? 'completed'
        : initialStatus === 'failed'
          ? 'failed'
          : 'idle'
  );
  const [ingestProgress, setIngestProgress] = useState(ingestion?.progress ?? 0);
  const [ingestError, setIngestError] = useState<string | null>(ingestion?.error ?? null);
  const [chunks, setChunks] = useState(chunkCount);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => stopPolling, []);

  const startPolling = (bookId: string) => {
    stopPolling();
    pollRef.current = setInterval(async () => {
      try {
        const response = await fetch(`/api/ai/ingest?bookId=${bookId}`);
        const payload = await response.json();
        if (!response.ok) throw new Error(payload?.error?.message ?? 'Status check failed');
        const status = payload.data as {
          status: string;
          progress: number;
          error: string | null;
          chunksCreated: number | null;
        };
        setIngestProgress(status.progress);
        if (status.status === 'completed') {
          stopPolling();
          setIngestState('completed');
          setChunks(status.chunksCreated ?? 0);
          toast.success('Book indexed — the AI can now answer questions about it.');
          router.refresh();
        } else if (status.status === 'failed') {
          stopPolling();
          setIngestState('failed');
          setIngestError(status.error ?? 'Ingestion failed');
        }
      } catch {
        // transient network errors — keep polling
      }
    }, 2000);
  };

  const startIndexing = async () => {
    setIngestState('running');
    setIngestProgress(5);
    setIngestError(null);
    try {
      const response = await fetch('/api/ai/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bookId: book.id }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Could not start indexing');
      startPolling(book.id);
    } catch (error) {
      setIngestState('failed');
      setIngestError(error instanceof Error ? error.message : 'Could not start indexing');
      toast.error(error instanceof Error ? error.message : 'Could not start indexing');
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      const response = await fetch(`/api/books/${book.id}`, { method: 'DELETE' });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Delete failed');
      toast.success('Book deleted');
      router.push('/library');
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Delete failed');
      setDeleting(false);
    }
  };

  const downloadFile = async (fileId: string) => {
    try {
      const response = await fetch(`/api/books/${book.id}/file?fileId=${fileId}`);
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error?.message ?? 'Could not create download link');
      window.open(payload.data.url, '_blank', 'noopener');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Download failed');
    }
  };

  const canRead = files.length > 0;

  return (
    <div className="space-y-4" data-testid="book-detail-actions">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild disabled={!canRead} data-testid="book-detail-read">
          {canRead ? (
            <Link href={`/reader/${book.id}`}>
              <PlayCircle /> Read
            </Link>
          ) : (
            <span>
              <PlayCircle /> Read (no file)
            </span>
          )}
        </Button>
        <Button variant="outline" onClick={() => setEditOpen(true)} data-testid="book-detail-edit">
          <Pencil /> Edit details
        </Button>
        <Button variant="outline" onClick={startIndexing} disabled={ingestState === 'running' || !canRead} data-testid="book-detail-index">
          {ingestState === 'running' ? (
            <Loader2 className="animate-spin" />
          ) : (
            <Sparkles />
          )}
          {ingestState === 'completed'
            ? 'Re-index for AI'
            : ingestState === 'running'
              ? 'Indexing…'
              : 'Index for AI'}
        </Button>
        <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDeleteOpen(true)} data-testid="book-detail-delete">
          <Trash2 /> Delete
        </Button>
      </div>

      {ingestState === 'running' ? (
        <div className="rounded-lg border bg-card p-3">
          <p className="mb-2 text-sm font-medium">Indexing for AI — extracting, chunking and embedding…</p>
          <Progress value={ingestProgress} />
        </div>
      ) : null}

      {ingestState === 'failed' ? (
        <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          Indexing failed{ingestError ? `: ${ingestError}` : ''}. You can try again.
        </p>
      ) : null}

      {ingestState === 'completed' ? (
        <p className="text-sm text-muted-foreground">
          <Sparkles className="mr-1 inline h-3.5 w-3.5 text-primary" />
          Indexed for AI · {chunks} chunks · ask questions in the{' '}
          <Link href={`/ai-assistant?bookId=${book.id}`} className="text-primary hover:underline">
            AI Assistant
          </Link>
          .
        </p>
      ) : null}

      {files.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2">
          {files.map((file) => (
            <Button
              key={file.id}
              variant="secondary"
              size="sm"
              onClick={() => void downloadFile(file.id)}
              data-testid="book-detail-download"
            >
              <Download /> {file.format.toUpperCase()} · {file.file_size_bytes ? `${(file.file_size_bytes / 1024 / 1024).toFixed(1)} MB` : 'download'}
            </Button>
          ))}
          <span className="ml-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
            <FileText className="h-3 w-3" /> private, signed links expire in 10 minutes
          </span>
        </div>
      ) : (
        <Badge variant="warning">No file attached — this record is metadata-only</Badge>
      )}

      <EditBookDialog
        open={editOpen}
        onOpenChange={setEditOpen}
        book={{
          id: book.id,
          title: book.title,
          author: book.author,
          category: book.category,
        }}
        onSaved={() => router.refresh()}
      />

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this book?"
        description={`“${book.title}” and its files, notes, bookmarks and progress will be permanently removed.`}
        confirmLabel="Delete book"
        loading={deleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
