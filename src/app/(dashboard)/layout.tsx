import { requirePageUser } from '@/lib/auth';
import { getProfile } from '@/services/profile.service';
import { AppShell } from '@/components/dashboard/app-shell';

export const dynamic = 'force-dynamic';

/**
 * Authenticated layout: server-side session check (defence in depth with the
 * middleware) + profile, then the responsive shell with the sidebar.
 *
 * `requirePageUser` is cached per request, so the layout and the page below
 * share a single Supabase auth round-trip instead of one each.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await requirePageUser();

  let displayName: string | null = null;
  try {
    const profile = await getProfile(user.id);
    displayName = profile.display_name;
  } catch {
    // profile issues should not block rendering
  }

  return (
    <AppShell email={user.email ?? ''} displayName={displayName}>
      {children}
    </AppShell>
  );
}
