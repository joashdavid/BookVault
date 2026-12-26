import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { aiIngestSchema } from '@/lib/validation/schemas';
import { getIngestStatus, ingestBook } from '@/services/ai.service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300; // large books take a while on Vercel

/** Start (or restart) the extract → chunk → embed pipeline for one book. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, aiIngestSchema);
    const result = await ingestBook(user.id, input.bookId);
    return jsonOk(result);
  } catch (err) {
    return handleApiError(err);
  }
}

/** Poll job status: GET /api/ai/ingest?bookId=… */
export async function GET(request: Request) {
  try {
    await requireUser();
    const bookId = new URL(request.url).searchParams.get('bookId');
    if (!bookId || !/^[0-9a-fA-F-]{36}$/.test(bookId)) {
      throw new ApiError(400, 'A valid bookId query parameter is required.', 'bad_request');
    }
    const status = await getIngestStatus(bookId);
    return jsonOk(status);
  } catch (err) {
    return handleApiError(err);
  }
}
