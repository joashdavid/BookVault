import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { ApiError } from '@/lib/api';
import type { Database } from '@/types/database.types';

function createSupabaseAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new ApiError(
      503,
      'Server storage is not configured: SUPABASE_SERVICE_ROLE_KEY is missing.',
      'not_configured'
    );
  }
  return createSupabaseClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type VaultAdminClient = ReturnType<typeof createSupabaseAdminClient>;

let cached: VaultAdminClient | null = null;

/**
 * Service-role client — SERVER ONLY. Bypasses RLS. Used exclusively after an
 * explicit ownership check for: downloading book files (AI text extraction),
 * importing external covers/files into user folders, and updating ingestion
 * job state. Never import this module from client code; the key is read from
 * SUPABASE_SERVICE_ROLE_KEY which is never exposed to the browser.
 */
export function createAdminClient(): VaultAdminClient {
  if (!cached) {
    cached = createSupabaseAdminClient();
  }
  return cached;
}

export function hasAdminClient(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}
