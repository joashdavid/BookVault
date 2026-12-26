import { ApiError, handleApiError, jsonOk, requireUser } from '@/lib/api';
import { getBookFileUrl } from '@/services/books.service';

export const dynamic = 'force-dynamic';

type RouteContext = { params: { bookId: string } };

/**
 * Issues a short-lived signed URL for a private book file after the user
 * client (RLS) confirmed the book is owned by the caller.
 */
export async function GET(request: Request, context: RouteContext) {
  try {
    await requireUser();
    const bookId = context.params.bookId;
    if (!/^[0-9a-fA-F-]{36}$/.test(bookId)) {
      throw new ApiError(400, 'Invalid book id.', 'bad_request');
    }
    const fileId = new URL(request.url).searchParams.get('fileId') ?? undefined;
    if (fileId && !/^[0-9a-fA-F-]{36}$/.test(fileId)) {
      throw new ApiError(400, 'Invalid file id.', 'bad_request');
    }
    const result = await getBookFileUrl(bookId, fileId);
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
