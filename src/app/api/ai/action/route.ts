import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { aiActionSchema } from '@/lib/validation/schemas';
import { runAiAction } from '@/services/ai.service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/** Summaries, chapter summaries, quizzes, study notes, key lessons, explain. */
export async function POST(request: Request) {
  try {
    await requireUser();
    const input = await parseBody(request, aiActionSchema);
    const answer = await runAiAction(input.action, input.bookId, {
      chapterIndex: input.chapterIndex,
      chapterTitle: input.chapterTitle,
      selection: input.selection,
    });
    return jsonOk(answer);
  } catch (err) {
    return handleApiError(err);
  }
}
