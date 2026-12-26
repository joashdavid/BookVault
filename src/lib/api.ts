import { NextResponse } from 'next/server';
import { ZodError, type ZodType, type z } from 'zod';
import { createClient } from '@/lib/supabase/server';

/** Typed error for route handlers — safe to serialize to the client. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code: string = 'error'
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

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

/** Resolves the authenticated user or throws a 401 ApiError. */
export async function requireUser() {
  const supabase = createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new ApiError(401, 'You must be signed in to do that.', 'unauthenticated');
  }
  return data.user;
}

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
