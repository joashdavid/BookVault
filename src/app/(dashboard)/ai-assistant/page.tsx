import { requirePageUser } from '@/lib/auth';
import { listBooks } from '@/services/books.service';
import { getAiStatus } from '@/services/ai.service';
import { AiAssistantView } from '@/components/ai/ai-assistant-view';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'AI Assistant' };

export default async function AiAssistantPage({
  searchParams,
}: {
  searchParams: { bookId?: string };
}) {
  await requirePageUser();

  const [books, ai] = await Promise.all([listBooks({ sort: 'title' }), Promise.resolve(getAiStatus())]);
  const preselected = searchParams.bookId && books.some((book) => book.id === searchParams.bookId)
    ? searchParams.bookId
    : null;

  return (
    <AiAssistantView
      aiConfigured={ai.aiConfigured}
      chatModel={ai.chatModel}
      books={books.map((book) => ({ id: book.id, title: book.title }))}
      initialBookId={preselected}
    />
  );
}
