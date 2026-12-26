import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { noteUpdateSchema } from '@/lib/validation/schemas';
import { deleteNote, updateNote } from '@/services/notes.service';

export const dynamic = 'force-dynamic';

type RouteContext = { params: { noteId: string } };

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const noteId = context.params.noteId;
    if (!/^[0-9a-fA-F-]{36}$/.test(noteId)) {
      throw new ApiError(400, 'Invalid note id.', 'bad_request');
    }
    const patch = await parseBody(request, noteUpdateSchema);
    const note = await updateNote(user.id, noteId, patch);
    return jsonOk(note);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const noteId = context.params.noteId;
    if (!/^[0-9a-fA-F-]{36}$/.test(noteId)) {
      throw new ApiError(400, 'Invalid note id.', 'bad_request');
    }
    await deleteNote(user.id, noteId);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
