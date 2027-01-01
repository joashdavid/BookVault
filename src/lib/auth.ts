import * as React from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { ApiError } from '@/lib/errors';

/**
 * React.cache exists in the React build bundled with Next.js. The plain
 * `react` package (18.3.x, used by unit tests outside Next) does not export
 * it, so fall back to the identity function there — the helpers still work,
 * just without per-request dedupe.
 */
type CacheFn = <T extends (...args: never[]) => unknown>(fn: T) => T;
const perRequestCache: CacheFn =
  typeof (React as { cache?: CacheFn }).cache === 'function'
    ? (React as { cache: CacheFn }).cache
    : (fn) => fn;

/**
 * Per-request cached auth resolution.
 *
 * Before this helper, every navigation paid THREE Supabase Auth round-trips:
 * middleware `getUser()` → layout `getUser()` → page `requireUser()`
 * (`getUser()` validates the JWT server-side, so each call is a real network
 * request to the Supabase auth endpoint — hundreds of ms on mobile
 * networks). That serialized latency was the main reason "page loading and
 * navigation is slow".
 *
 * `React.cache` dedupes the promise within a single server request, so the
 * layout, the page and any service that needs the user share exactly ONE
 * auth round-trip. Scope note: the middleware cannot join this cache (it
 * runs in a separate edge runtime pass and is also responsible for rotating
 * refresh tokens), so a navigation still costs one auth check there — that
 * one is required for session refresh and route protection.
 */
export const getAuthedUser = perRequestCache(async () => {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
});

/** Server-component guard: redirects to /login when unauthenticated. */
export async function requirePageUser() {
  const user = await getAuthedUser();
  if (!user) redirect('/login');
  return user;
}

/** Route-handler guard: throws a 401 ApiError when unauthenticated. */
export async function requireApiUser() {
  const user = await getAuthedUser();
  if (!user) {
    throw new ApiError(401, 'You must be signed in to do that.', 'unauthenticated');
  }
  return user;
}
