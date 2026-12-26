import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { conversationUpdateSchema } from '@/lib/validation/schemas';
import {
  deleteConversation,
  getConversationWithMessages,
  renameConversation,
} from '@/services/conversations.service';

export const dynamic = 'force-dynamic';

interface RouteContext {
  params: { conversationId: string };
}

/** Load one conversation with its full message history (owner only). */
export async function GET(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { conversationId } = context.params;
    if (!/^[0-9a-fA-F-]{36}$/.test(conversationId)) {
      throw new ApiError(400, 'A valid conversationId is required.', 'bad_request');
    }
    const conversation = await getConversationWithMessages(user.id, conversationId);
    return jsonOk(conversation);
  } catch (err) {
    return handleApiError(err);
  }
}

/** Rename a conversation. */
export async function PATCH(request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { conversationId } = context.params;
    if (!/^[0-9a-fA-F-]{36}$/.test(conversationId)) {
      throw new ApiError(400, 'A valid conversationId is required.', 'bad_request');
    }
    const input = await parseBody(request, conversationUpdateSchema);
    const conversation = await renameConversation(user.id, conversationId, input.title);
    return jsonOk(conversation);
  } catch (err) {
    return handleApiError(err);
  }
}

/** Delete a conversation (messages cascade). */
export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const user = await requireUser();
    const { conversationId } = context.params;
    if (!/^[0-9a-fA-F-]{36}$/.test(conversationId)) {
      throw new ApiError(400, 'A valid conversationId is required.', 'bad_request');
    }
    await deleteConversation(user.id, conversationId);
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
