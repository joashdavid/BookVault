import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { conversationCreateSchema } from '@/lib/validation/schemas';
import { createConversation, listConversations } from '@/services/conversations.service';

export const dynamic = 'force-dynamic';

/** List the signed-in user's conversations (newest first), optionally searched. */
export async function GET(request: Request) {
  try {
    const user = await requireUser();
    const url = new URL(request.url);
    const search = url.searchParams.get('q')?.slice(0, 100) ?? undefined;
    const conversations = await listConversations(user.id, search);
    return jsonOk(conversations);
  } catch (err) {
    return handleApiError(err);
  }
}

/** Start a new conversation, optionally scoped to one owned book. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, conversationCreateSchema);
    const conversation = await createConversation(user.id, input.bookId ?? null, input.title);
    return jsonOk(conversation, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
