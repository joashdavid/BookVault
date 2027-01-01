import { requirePageUser } from '@/lib/auth';
import { listAllBookmarks } from '@/services/bookmarks.service';
import { listAllNotes } from '@/services/notes.service';
import { BookmarksView } from '@/components/reader/bookmarks-view';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Bookmarks & Notes' };

export default async function BookmarksPage() {
  await requirePageUser();

  const [bookmarks, notes] = await Promise.all([listAllBookmarks(), listAllNotes()]);
  return <BookmarksView initialBookmarks={bookmarks} initialNotes={notes} />;
}
