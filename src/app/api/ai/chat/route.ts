import { ApiError, handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { aiChatSchema } from '@/lib/validation/schemas';
import { answerQuestion, answerInConversation, answerInConversationStream } from '@/services/ai.service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * RAG question answering over the user's own books, with citations.
 *  • conversationId present → persisted to chat history (owned by the user);
 *  • absent → ephemeral answer (reader's quick-ask panel);
 *  • stream: true → server-sent events (meta → deltas → done), same
 *    persistence rules (assistant message saved only after the full answer
 *    validated non-empty).
 */
export async function POST(request: Request) {
  try {
    const user = await requireUser();
    const input = await parseBody(request, aiChatSchema);

    if (input.stream) {
      const encoder = new TextEncoder();
      const eventStream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const send = (event: Record<string, unknown>) => {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          };
          try {
            for await (const event of answerInConversationStream(user.id, {
              question: input.question,
              bookId: input.bookId ?? null,
              conversationId: input.conversationId ?? null,
              matchCount: input.matchCount ?? 8,
            })) {
              send(event);
            }
            send({ type: 'end' });
            controller.close();
          } catch (err) {
            const message =
              err instanceof ApiError
                ? err.message
                : 'The AI could not answer right now. Please try again.';
            send({ type: 'error', message });
            controller.close();
          }
        },
      });
      return new Response(eventStream, {
        headers: {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    if (input.conversationId) {
      const answer = await answerInConversation(user.id, {
        question: input.question,
        bookId: input.bookId ?? null,
        conversationId: input.conversationId,
        matchCount: input.matchCount ?? 8,
      });
      return jsonOk(answer);
    }
    const answer = await answerQuestion(input.question, input.bookId ?? null, input.matchCount ?? 8);
    return jsonOk(answer);
  } catch (err) {
    return handleApiError(err);
  }
}
