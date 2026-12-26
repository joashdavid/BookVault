import { handleApiError, jsonOk } from '@/lib/api';
import { listGenres } from '@/services/books.service';
import { requireUser } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireUser();
    const genres = await listGenres();
    return jsonOk(genres);
  } catch (err) {
    return handleApiError(err);
  }
}
