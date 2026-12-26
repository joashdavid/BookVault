import { handleApiError, jsonOk, parseQuery, requireUser } from '@/lib/api';
import { discoverQuerySchema } from '@/lib/validation/schemas';
import { searchDiscovery } from '@/services/discovery.service';

export const dynamic = 'force-dynamic';

/** Search Google Books + Open Library + Project Gutenberg in parallel. */
export async function GET(request: Request) {
  try {
    await requireUser();
    const query = parseQuery(request, discoverQuerySchema);
    const result = await searchDiscovery(query.q, query.source);
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}
