import { requirePageUser } from '@/lib/auth';
import { listBooks, listGenres, countBooks } from '@/services/books.service';
import { LibraryView } from '@/components/library/library-view';
import { getAiStatus } from '@/services/ai.service';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'My Library' };

const LIBRARY_PAGE_SIZE = 60;

export default async function LibraryPage() {
  const user = await requirePageUser();

  // First page + exact total; further pages load client-side on demand.
  const [books, genres, total] = await Promise.all([
    listBooks({ sort: 'recent', limit: LIBRARY_PAGE_SIZE }),
    listGenres(),
    countBooks(),
  ]);
  const ai = getAiStatus();

  return (
    <LibraryView
      initialBooks={books}
      initialTotal={total}
      genres={genres}
      aiConfigured={ai.aiConfigured}
      userId={user.id}
    />
  );
}
