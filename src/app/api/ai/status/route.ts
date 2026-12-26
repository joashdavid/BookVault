import { handleApiError, jsonOk, requireUser } from '@/lib/api';
import { getAiStatus } from '@/services/ai.service';

export const dynamic = 'force-dynamic';

/** Whether AI features are configured on the server (no secrets returned). */
export async function GET() {
  try {
    await requireUser();
    return jsonOk(getAiStatus());
  } catch (err) {
    return handleApiError(err);
  }
}
