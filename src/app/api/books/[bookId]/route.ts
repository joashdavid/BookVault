import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { bookUpdateSchema } from '@/lib/validation/schemas';
import { deleteBook, getBookWithMeta, updateBook } from '@/services/books.service';

export const dynamic = 'force-dynamic';

type RouteContext = { params: { bookId: string } };

function parseBookId(context: RouteContext): string {
  const bookId = context.params.bookId;
  if (!/^[0-9a-fA-F-]{36}$/.test(bookId)) {
    throw new ApiError(400, 'Invalid book id.', 'bad_request');
  }
  return bookId;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireUser();
    const bookId = parseBookId(context);
    const book = await getBookWithMeta(bookId);
    return jsonOk(book);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const bookId = parseBookId(context);
    const patch = await parseBody(request, bookUpdateSchema);
    const book = await updateBook(bookId, patch);
    return jsonOk(book);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const bookId = parseBookId(context);
    await deleteBook(bookId);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
