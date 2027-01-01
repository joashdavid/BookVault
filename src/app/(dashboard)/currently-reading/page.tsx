import { BookOpenCheck } from 'lucide-react';
import { listCurrentlyReading } from '@/services/progress.service';
import { requireUser } from '@/lib/api';
import { PageHeader } from '@/components/shared/page-header';
import { EmptyState } from '@/components/shared/empty-state';
import { CurrentlyReadingCard } from '@/components/dashboard/currently-reading-card';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Currently Reading' };

export default async function CurrentlyReadingPage() {
  const user = await requireUser();
  const books = await listCurrentlyReading(48);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Currently Reading"
        description="Every book you have open — progress and last read time are saved automatically."
      />

      {books.length === 0 ? (
        <EmptyState
          icon={BookOpenCheck}
          title="Nothing in progress"
          description="Open any book from your library. BookVault remembers the exact page or chapter and offers it here."
          action={{ label: 'Browse the library', href: '/library' }}
        />
      ) : (
        <div
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
          data-testid="currently-reading-grid"
        >
          {books.map((book) => (
            <CurrentlyReadingCard key={book.id} book={book} />
          ))}
        </div>
      )}
    </div>
  );
}
