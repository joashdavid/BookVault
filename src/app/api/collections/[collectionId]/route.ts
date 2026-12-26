import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { collectionUpdateSchema } from '@/lib/validation/schemas';
import { deleteCollection, updateCollection } from '@/services/collections.service';

export const dynamic = 'force-dynamic';

type RouteContext = { params: { collectionId: string } };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    await requireUser();
    const collectionId = context.params.collectionId;
    if (!/^[0-9a-fA-F-]{36}$/.test(collectionId)) {
      throw new ApiError(400, 'Invalid collection id.', 'bad_request');
    }
    const patch = await parseBody(request, collectionUpdateSchema);
    const collection = await updateCollection(collectionId, patch);
    return jsonOk(collection);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    await requireUser();
    const collectionId = context.params.collectionId;
    if (!/^[0-9a-fA-F-]{36}$/.test(collectionId)) {
      throw new ApiError(400, 'Invalid collection id.', 'bad_request');
    }
    await deleteCollection(collectionId);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
