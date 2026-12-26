import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { discoverImportSchema } from '@/lib/validation/schemas';
import { importDiscoveryBook } from '@/services/discovery.service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Import a discovered book. For Project Gutenberg (public domain) the file is
 * downloaded into the user's private storage; for Google Books / Open Library
 * only metadata, cover and legitimate source links are stored.
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, discoverImportSchema);
    const result = await importDiscoveryBook(user.id, input.source, input.sourceId);
    return jsonOk(result, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
