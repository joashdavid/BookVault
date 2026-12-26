import { handleApiError, jsonOk, parseBody, requireUser } from '@/lib/api';
import { profileUpdateSchema } from '@/lib/validation/schemas';
import { getProfile, updateProfile } from '@/services/profile.service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const user = await requireUser();
    const profile = await getProfile(user.id);
    return jsonOk(profile);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requireUser();
    const patch = await parseBody(request, profileUpdateSchema);
    const profile = await updateProfile(user.id, patch);
    return jsonOk(profile);
  } catch (err) {
    return handleApiError(err);
  }
}
