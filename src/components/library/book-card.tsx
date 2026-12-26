'use client';

import Link from 'next/link';
import { MoreVertical, Pencil, PlayCircle, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Progress } from '@/components/ui/progress';
import { BookCover } from '@/components/shared/book-cover';
import { useSignedCover } from '@/hooks/use-signed-cover';
import { cn } from '@/lib/utils';
import type { BookListItem } from '@/types';

export type BookCardItem = BookListItem;

interface BookCardProps {
  book: BookCardItem;
  onEdit: () => void;
  onDelete: () => void;
}

const STATUS_BADGE = {
  reading: { label: 'Reading', variant: 'info' as const },
  completed: { label: 'Completed', variant: 'success' as const },
  not_started: { label: 'Not started', variant: 'muted' as const },
};

export function BookCard({ book, onEdit, onDelete }: BookCardProps) {
  const { url: coverUrl } = useSignedCover(book.id, book.cover_path);

  return (
    <div
      className="group relative flex flex-col rounded-xl border bg-card p-3 shadow-sm transition-shadow hover:shadow-md"
      data-testid="book-card"
      data-book-id={book.id}
    >
      <Link href={`/library/${book.id}`} className="block" aria-label={`Open ${book.title}`}>
        <BookCover seed={book.id} title={book.title} author={book.author} src={coverUrl} />
      </Link>

      <div className="mt-2.5 min-w-0 flex-1">
        <Link href={`/library/${book.id}`}>
          <p className="truncate text-sm font-semibold leading-snug" data-testid="book-card-title">
            {book.title}
          </p>
        </Link>
        <p className="truncate text-xs text-muted-foreground">{book.author ?? 'Unknown author'}</p>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {book.formats.map((format) => (
          <Badge key={format} variant="outline" className="px-1.5 py-0 text-[10px] uppercase">
            {format}
          </Badge>
        ))}
        <Badge variant={STATUS_BADGE[book.status].variant} className="px-1.5 py-0 text-[10px]">
          {STATUS_BADGE[book.status].label}
        </Badge>
      </div>

      {book.status === 'reading' ? (
        <div className="mt-2">
          <Progress value={book.progress_percent} className="h-1" />
        </div>
      ) : null}

      <div className="absolute right-2 top-2 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="secondary"
              size="icon-sm"
              aria-label={`Actions for ${book.title}`}
              data-testid="book-actions"
            >
              <MoreVertical />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild>
              <Link href={`/reader/${book.id}`} data-testid="book-read">
                <PlayCircle /> Read
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onEdit} data-testid="book-edit">
              <Pencil /> Edit details
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onDelete} className="text-destructive" data-testid="book-delete">
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {book.status === 'reading' ? (
        <Button asChild size="sm" className={cn('mt-3 w-full')}>
          <Link href={`/reader/${book.id}`}>Continue · {Math.round(book.progress_percent)}%</Link>
        </Button>
      ) : (
        <Button asChild size="sm" variant="secondary" className="mt-3 w-full">
          <Link href={`/reader/${book.id}`}>{book.status === 'completed' ? 'Read again' : 'Start reading'}</Link>
        </Button>
      )}
    </div>
  );
}
