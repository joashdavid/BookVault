import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { noteCreateSchema } from '@/lib/validation/schemas';
import { createNote, listAllNotes, listBookNotes } from '@/services/notes.service';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    await requireUser();
    const url = new URL(request.url);
    const bookId = url.searchParams.get('bookId');
    const q = url.searchParams.get('q') ?? undefined;

    if (bookId) {
      if (!/^[0-9a-fA-F-]{36}$/.test(bookId)) {
        throw new ApiError(400, 'Invalid bookId.', 'bad_request');
      }
      return jsonOk(await listBookNotes(bookId));
    }
    return jsonOk(await listAllNotes(q));
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, noteCreateSchema);
    const note = await createNote(user.id, input);
    return jsonOk(note, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
