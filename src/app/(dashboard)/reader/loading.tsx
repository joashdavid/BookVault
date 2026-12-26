import { Skeleton } from '@/components/ui/skeleton';

/** Route-level skeleton: reader shell layout while the book file URL resolves. */
export default function ReaderLoading() {
  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-2" data-testid="reader-skeleton">
      <div className="flex items-center gap-2 border-b bg-card px-2 py-1.5">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-24" />
      </div>
      <Skeleton className="min-h-0 flex-1 rounded-lg" />
    </div>
  );
}
