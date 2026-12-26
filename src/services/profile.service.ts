import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/api';
import type { Profile, ProfileRow } from '@/types';

export async function getProfile(userId: string): Promise<Profile> {
  const supabase = createClient();
  const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (data) return data;

  // Self-heal for accounts created before the profile trigger existed.
  const { data: created, error } = await supabase
    .from('profiles')
    .insert({ id: userId })
    .select('*')
    .single();
  if (error || !created) {
    throw new ApiError(500, 'Could not load your profile.', 'profile_failed');
  }
  return created;
}

export async function updateProfile(
  userId: string,
  patch: {
    displayName?: string;
    dailyReadingGoalMinutes?: number;
    autoIngest?: boolean;
    readingMode?: 'single' | 'continuous';
  }
): Promise<Profile> {
  const supabase = createClient();
  const update: Partial<ProfileRow> = {};
  if (patch.displayName !== undefined) update.display_name = patch.displayName;
  if (patch.dailyReadingGoalMinutes !== undefined) {
    update.daily_reading_goal_minutes = patch.dailyReadingGoalMinutes;
  }
  if (patch.autoIngest !== undefined) update.auto_ingest = patch.autoIngest;
  if (patch.readingMode !== undefined) update.reading_mode = patch.readingMode;

  const { data, error } = await supabase
    .from('profiles')
    .update(update)
    .eq('id', userId)
    .select('*')
    .single();
  if (error) throw new ApiError(500, `Could not update your profile: ${error.message}`, 'update_failed');
  return data;
}
