import { handleApiError, jsonOk, parseBody, parseQuery, requireUser } from '@/lib/api';
import { bookCreateSchema, bookListQuerySchema } from '@/lib/validation/schemas';
import { countBooks, createBookFromFile, listBooks, listGenres } from '@/services/books.service';
import { getProfile } from '@/services/profile.service';
import { isOpenAiConfigured } from '@/lib/ai/openai';
import { isJinaConfigured } from '@/lib/ai/jina';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireUser();
    const filters = parseQuery(request, bookListQuerySchema);
    // The total must reflect the SAME filters as the page — otherwise the
    // library header and the Load More counter keep promising unfiltered
    // books while the grid shows a filtered set.
    const [books, total] = await Promise.all([listBooks(filters), countBooks(filters)]);
    return jsonOk({ books, total });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Register a book whose file the browser already uploaded straight to the
 * private `book-files` bucket (bypasses serverless body-size limits). The
 * server validates ownership of the storage path, content-sniffs the file and
 * extracts metadata.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, bookCreateSchema);
    const book = await createBookFromFile(user.id, input);

    const [profile] = await Promise.all([getProfile(user.id)]);
    const autoIngest = profile.auto_ingest && isOpenAiConfigured() && isJinaConfigured();

    return jsonOk({ book, autoIngest }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
