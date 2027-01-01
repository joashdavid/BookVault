import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { listCollections } from '@/services/collections.service';
import { listBooks } from '@/services/books.service';
import { CollectionsView } from '@/components/collections/collections-view';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Collections' };

export default async function CollectionsPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [collections, books] = await Promise.all([
    listCollections(),
    listBooks({ sort: 'title' }),
  ]);

  return (
    <CollectionsView
      initialCollections={collections}
      books={books.map((book) => ({ id: book.id, title: book.title, author: book.author }))}
    />
  );
}
