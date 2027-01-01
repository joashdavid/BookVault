import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/library',
  '/discover',
  '/collections',
  '/reader',
  '/ai-assistant',
  '/statistics',
  '/settings',
  '/bookmarks',
  '/currently-reading',
];

const AUTH_ROUTES = ['/login', '/register'];

function hasSessionCookies(request: NextRequest): boolean {
  // Supabase SSR stores the session in cookies named `sb-<project-ref>-auth-token`
  // (chunked variants get `.0`, `.1`, … suffixes). No such cookie → there is no
  // session to validate, so the auth round-trip below can be skipped entirely.
  return request.cookies.getAll().some((cookie) => cookie.name.startsWith('sb-'));
}

/**
 * Refreshes the Supabase auth session cookie on navigation and enforces
 * route protection. Server components re-check auth (defence in depth).
 *
 * Performance: `getUser()` is a real network round-trip to the Supabase auth
 * endpoint, so it is only executed where its result changes the outcome —
 * protected pages and the auth routes. Public routes (landing, /reader-dev)
 * pass straight through, which removes one serialized auth latency from
 * every visit. Protected routes without any session cookie redirect to
 * /login immediately, also without the network call.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const response = NextResponse.next({ request });

  // Without credentials (e.g. CI build smoke) skip the auth dance entirely.
  if (!url || !anonKey) return response;

  const { pathname, search } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
  const isAuthRoute = AUTH_ROUTES.includes(pathname);

  // Public routes never depended on middleware auth decisions.
  if (!isProtected && !isAuthRoute) return response;

  // Fast path: a protected route with no session cookie can only end at the
  // login screen — skip the auth network call.
  if (isProtected && !isAuthRoute && !hasSessionCookies(request)) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    redirectUrl.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(redirectUrl);
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          request.cookies.set(name, value);
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  // Do not run code between createServerClient and getUser().
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && isProtected) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/login';
    redirectUrl.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(redirectUrl);
  }

  if (user && isAuthRoute) {
    const redirectUrl = request.nextUrl.clone();
    redirectUrl.pathname = '/dashboard';
    redirectUrl.search = '';
    return NextResponse.redirect(redirectUrl);
  }

  return response;
}
