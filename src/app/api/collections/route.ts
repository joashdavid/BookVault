import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { collectionCreateSchema } from '@/lib/validation/schemas';
import { createCollection, listCollections } from '@/services/collections.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireUser();
    const collections = await listCollections();
    return jsonOk(collections);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, collectionCreateSchema);
    const collection = await createCollection(user.id, input);
    return jsonOk(collection, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
