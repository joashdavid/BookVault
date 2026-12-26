import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { listAllBookmarks } from '@/services/bookmarks.service';
import { listAllNotes } from '@/services/notes.service';
import { BookmarksView } from '@/components/reader/bookmarks-view';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Bookmarks & Notes' };

export default async function BookmarksPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [bookmarks, notes] = await Promise.all([listAllBookmarks(), listAllNotes()]);
  return <BookmarksView initialBookmarks={bookmarks} initialNotes={notes} />;
}
