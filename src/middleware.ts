import { type NextRequest } from 'next/server';
import { updateSession } from '@/lib/supabase/middleware';

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match everything except static assets, the API layer and the PDF worker.
     * API routes perform their own auth checks.
     */
    '/((?!api|_next/static|_next/image|pdf.worker.min.mjs|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt)$).*)',
  ],
};
