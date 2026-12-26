import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { getProfile } from '@/services/profile.service';
import { getAiStatus } from '@/services/ai.service';
import { hasAdminClient } from '@/lib/supabase/admin';
import { SettingsView } from '@/components/settings/settings-view';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Settings' };

export default async function SettingsPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const [profile, ai] = await Promise.all([getProfile(user.id), Promise.resolve(getAiStatus())]);

  return (
    <SettingsView
      email={user.email ?? ''}
      profile={{
        displayName: profile.display_name,
        dailyReadingGoalMinutes: profile.daily_reading_goal_minutes,
        autoIngest: profile.auto_ingest,
        readingMode: profile.reading_mode === 'single' ? 'single' : 'continuous',
      }}
      aiConfigured={ai.aiConfigured}
      chatModel={ai.chatModel}
      storageConfigured={hasAdminClient()}
    />
  );
}
