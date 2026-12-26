import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { bookmarkCreateSchema } from '@/lib/validation/schemas';
import { createBookmark, listAllBookmarks, listBookBookmarks } from '@/services/bookmarks.service';
import { ApiError } from '@/lib/api';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireUser();
    const bookId = new URL(request.url).searchParams.get('bookId');
    const q = new URL(request.url).searchParams.get('q') ?? undefined;

    if (bookId) {
      if (!/^[0-9a-fA-F-]{36}$/.test(bookId)) {
        throw new ApiError(400, 'Invalid bookId.', 'bad_request');
      }
      return jsonOk(await listBookBookmarks(bookId));
    }
    return jsonOk(await listAllBookmarks(q));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, bookmarkCreateSchema);
    const bookmark = await createBookmark(user.id, input);
    return jsonOk(bookmark, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
