/**
 * Typed error for API route handlers and services — safe to serialize to the
 * client. Lives in its own module so `lib/api.ts` and `lib/auth.ts` can share
 * it without a circular import.
 */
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
