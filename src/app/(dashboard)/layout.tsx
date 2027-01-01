import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { getProfile } from '@/services/profile.service';
import { AppShell } from '@/components/dashboard/app-shell';

export const dynamic = 'force-dynamic';

/**
 * Authenticated layout: server-side session check (defence in depth with the
 * middleware) + profile, then the responsive shell with the sidebar.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect('/login');
  }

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
