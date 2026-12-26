import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { aiActionSchema } from '@/lib/validation/schemas';
import { runAiAction } from '@/services/ai.service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Summaries, chapter summaries, quizzes, study notes, key lessons, explain. */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, aiActionSchema);
    const answer = await runAiAction(user.id, input.action, input.bookId, {
      chapterIndex: input.chapterIndex,
      chapterTitle: input.chapterTitle,
      selection: input.selection,
      // undefined → ephemeral (reader panel); null → new conversation;
      // string → append to that conversation.
      conversationId: 'conversationId' in input ? (input.conversationId ?? null) : undefined,
    });
    return jsonOk(answer);
  } catch (err) {
    return handleApiError(err);
  }
}
