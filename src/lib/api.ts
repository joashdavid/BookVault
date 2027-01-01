import { NextResponse } from 'next/server';
import { ZodError, type ZodType, type z } from 'zod';
import { requireApiUser } from '@/lib/auth';
import { ApiError } from '@/lib/errors';

// Re-exported for backwards compatibility — every service and route handler
// imports ApiError from '@/lib/api'. The class itself lives in lib/errors.ts
// so lib/auth.ts can use it without a circular import.
export { ApiError };

export function jsonOk<T>(data: T, init?: ResponseInit): NextResponse {
  return NextResponse.json({ data }, init);
}

export function handleApiError(err: unknown): NextResponse {
  if (err instanceof ApiError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message } },
      { status: err.status }
    );
  }
  if (err instanceof ZodError) {
    const message = err.errors
      .map((issue) => `${issue.path.join('.') || 'input'}: ${issue.message}`)
      .join('; ');
    return NextResponse.json(
      { error: { code: 'validation_error', message } },
      { status: 400 }
    );
  }
  // Never leak internals (stack traces, driver messages) to clients.
  console.error('[api] unexpected error:', err);
  return NextResponse.json(
    { error: { code: 'internal_error', message: 'Something went wrong. Please try again.' } },
    { status: 500 }
  );
}

/**
 * Resolves the authenticated user or throws a 401 ApiError.
 *
 * Delegates to the per-request cached `getAuthedUser` so pages and route
 * handlers that call this multiple times (layout + page, or several services)
 * share one Supabase auth round-trip instead of one per call — a direct fix
 * for slow navigation. Same signature and behaviour as before.
 */
export const requireUser = requireApiUser;

export async function parseBody<S extends ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new ApiError(400, 'Request body must be valid JSON.', 'bad_request');
  }
  return schema.parse(json) as z.infer<S>;
}

export function parseQuery<S extends ZodType>(request: Request, schema: S): z.infer<S> {
  const params = Object.fromEntries(new URL(request.url).searchParams.entries());
  return schema.parse(params) as z.infer<S>;
}
