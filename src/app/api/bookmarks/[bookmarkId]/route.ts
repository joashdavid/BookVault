import { ApiError, handleApiError, jsonOk, requireUser } from '@/lib/api';
import { deleteBookmark } from '@/services/bookmarks.service';

export const dynamic = 'force-dynamic';

type RouteContext = { params: { bookmarkId: string } };

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const bookmarkId = context.params.bookmarkId;
    if (!/^[0-9a-fA-F-]{36}$/.test(bookmarkId)) {
      throw new ApiError(400, 'Invalid bookmark id.', 'bad_request');
    }
    await deleteBookmark(user.id, bookmarkId);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
