'use client';

import { createBrowserClient } from '@supabase/ssr';
import type { Database } from '@/types/database.types';

function createSupabaseBrowserClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.'
    );
  }
  return createBrowserClient<Database>(url, anonKey);
}

type VaultBrowserClient = ReturnType<typeof createSupabaseBrowserClient>;

let cached: VaultBrowserClient | null = null;

/** Browser-side Supabase client (RLS-protected). Client components only. */
export function createClient(): VaultBrowserClient {
  if (!cached) {
    cached = createSupabaseBrowserClient();
  }
  return cached;
}
