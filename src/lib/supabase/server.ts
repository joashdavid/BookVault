import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import type { Database } from '@/types/database.types';

function createSupabaseServerClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (see .env.example).'
    );
  }

  const cookieStore = cookies();

  return createServerClient<Database>(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component — the middleware refreshes
          // sessions, so this is safe to ignore.
        }
      },
    },
  });
}

export type VaultServerClient = ReturnType<typeof createSupabaseServerClient>;

/**
 * Server-side Supabase client bound to the REQUEST cookies.
 * A fresh client is created for every call — caching one at module level
 * pinned it to the first request's cookie store, so token refreshes
 * (Supabase rotates refresh tokens) intermittently 401'd later requests on
 * warm server processes. That was the root cause of "the second uploaded
 * book never appears": its registration POST failed while the first worked.
 */
export function createClient(): VaultServerClient {
  return createSupabaseServerClient();
}
