import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { collectionBooksSchema } from '@/lib/validation/schemas';
import { listCollectionBookIds, setCollectionBooks } from '@/services/collections.service';

export const dynamic = 'force-dynamic';

type RouteContext = { params: { collectionId: string } };

/** Full membership list for the manage dialog. */
export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireUser();
    const collectionId = context.params.collectionId;
    if (!/^[0-9a-fA-F-]{36}$/.test(collectionId)) {
      throw new ApiError(400, 'Invalid collection id.', 'bad_request');
    }
    const bookIds = await listCollectionBookIds(collectionId);
    return jsonOk(bookIds);
  } catch (err) {
    return handleApiError(err);
  }
}

/** Add/remove books from a collection (books may belong to many). */
export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const collectionId = context.params.collectionId;
    if (!/^[0-9a-fA-F-]{36}$/.test(collectionId)) {
      throw new ApiError(400, 'Invalid collection id.', 'bad_request');
    }
    const input = await parseBody(request, collectionBooksSchema);
    const result = await setCollectionBooks(
      user.id,
      collectionId,
      input.addBookIds ?? [],
      input.removeBookIds ?? []
    );
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
