import { createClient } from '@/lib/supabase/server';
import { ApiError, handleApiError, jsonOk, requireUser } from '@/lib/api';

export const dynamic = 'force-dynamic';

type RouteContext = { params: { bookId: string } };

const MAX_COVER_PATH = 1024;

/**
 * GET — signed cover URL (or null) for <img src>.
 * POST — registers a cover the browser uploaded to `book-covers/<uid>/<bookId>/…`.
 */
export async function GET(_request: Request, context: RouteContext) {
  try {
    await requireUser();
    const bookId = context.params.bookId;
    if (!/^[0-9a-fA-F-]{36}$/.test(bookId)) {
      throw new ApiError(400, 'Invalid book id.', 'bad_request');
    }

    const supabase = createClient();
    const { data: book } = await supabase
      .from('books')
      .select('cover_path')
      .eq('id', bookId)
      .maybeSingle();
    if (!book?.cover_path) return jsonOk({ url: null });

    const { data: signed, error } = await supabase.storage
      .from('book-covers')
      .createSignedUrl(book.cover_path, 3600);
    if (error || !signed) return jsonOk({ url: null });
    return jsonOk({ url: signed.signedUrl });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const bookId = context.params.bookId;
    if (!/^[0-9a-fA-F-]{36}$/.test(bookId)) {
      throw new ApiError(400, 'Invalid book id.', 'bad_request');
    }

    const body = (await request.json().catch(() => null)) as { coverPath?: string } | null;
    if (
      !body?.coverPath ||
      typeof body.coverPath !== 'string' ||
      body.coverPath.length > MAX_COVER_PATH ||
      !body.coverPath.startsWith(`${user.id}/${bookId}/`)
    ) {
      throw new ApiError(400, 'coverPath must point inside your own folder.', 'bad_request');
    }

    const supabase = createClient();
    const { error } = await supabase
      .from('books')
      .update({ cover_path: body.coverPath })
      .eq('id', bookId);
    if (error) throw new ApiError(500, 'Could not attach the cover.', 'update_failed');

    return jsonOk({ coverPath: body.coverPath });
  } catch (err) {
    return handleApiError(err);
  }
}
