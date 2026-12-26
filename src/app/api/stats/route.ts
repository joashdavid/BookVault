import { handleApiError, jsonOk, requireUser } from '@/lib/api';
import { getStatistics } from '@/services/stats.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const statistics = await getStatistics(user.id);
    return jsonOk(statistics);
  } catch (err) {
    return handleApiError(err);
  }
}
