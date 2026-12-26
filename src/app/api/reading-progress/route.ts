import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { readingProgressSchema } from '@/lib/validation/schemas';
import { getProgress, saveReadingProgress } from '@/services/progress.service';
import { ApiError } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireUser();
    const bookId = new URL(request.url).searchParams.get('bookId');
    if (!bookId || !/^[0-9a-fA-F-]{36}$/.test(bookId)) {
      throw new ApiError(400, 'A valid bookId query parameter is required.', 'bad_request');
    }
    const progress = await getProgress(bookId);
    return jsonOk(progress);
  } catch (err) {
    return handleApiError(err);
  }
}

/** Upsert progress — also receives the reading-time heartbeat. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, readingProgressSchema);
    await saveReadingProgress(user.id, input);
    return jsonOk({ saved: true });
  } catch (err) {
    return handleApiError(err);
  }
}
