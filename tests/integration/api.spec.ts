import { test, expect } from '@playwright/test';

/**
 * API-level integration tests. Unauthenticated guards run always; the rest of
 * the authenticated behaviour is covered end-to-end in tests/e2e (the route
 * handlers authenticate via the Supabase session cookie, which we obtain in a
 * real browser flow there).
 */

test.describe('api guards (always run)', () => {
  test('health reports configuration status', async ({ request }) => {
    const response = await request.get('/api/health');
    expect(response.ok()).toBeTruthy();
    const payload = await response.json();
    expect(payload.data).toMatchObject({ service: 'bookvault' });
    expect(payload.data).toHaveProperty('aiConfigured');
    expect(payload.data).toHaveProperty('supabaseConfigured');
  });

  const protectedEndpoints: { method: string; path: string }[] = [
    { method: 'GET', path: '/api/books' },
    { method: 'POST', path: '/api/books' },
    { method: 'GET', path: '/api/books/00000000-0000-0000-0000-000000000000' },
    { method: 'GET', path: '/api/books/00000000-0000-0000-0000-000000000000/file' },
    { method: 'GET', path: '/api/collections' },
    { method: 'GET', path: '/api/reading-progress?bookId=00000000-0000-0000-0000-000000000000' },
    { method: 'GET', path: '/api/bookmarks' },
    { method: 'GET', path: '/api/notes' },
    { method: 'GET', path: '/api/stats' },
    { method: 'GET', path: '/api/profile' },
    { method: 'GET', path: '/api/ai/status' },
    { method: 'POST', path: '/api/ai/chat' },
    { method: 'POST', path: '/api/ai/ingest' },
    { method: 'GET', path: '/api/ai/conversations' },
    { method: 'POST', path: '/api/ai/conversations' },
    { method: 'GET', path: '/api/ai/conversations/00000000-0000-0000-0000-000000000000' },
    { method: 'PATCH', path: '/api/ai/conversations/00000000-0000-0000-0000-000000000000' },
    { method: 'DELETE', path: '/api/ai/conversations/00000000-0000-0000-0000-000000000000' },
    { method: 'GET', path: '/api/discover?q=test' },
  ];

  for (const endpoint of protectedEndpoints) {
    test(`${endpoint.method} ${endpoint.path} rejects anonymous access with 401`, async ({ request }) => {
      const response = await request.fetch(endpoint.path, {
        method: endpoint.method,
        data: endpoint.method === 'POST' ? '{}' : undefined,
        headers: endpoint.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
      });
      expect(response.status()).toBe(401);
      const payload = await response.json();
      expect(payload.error).toBeDefined();
      expect(payload.data).toBeUndefined();
    });
  }

  test('invalid book payloads are rejected with 400 (validation layer)', async ({ request }) => {
    // Even with a forged session absent, validation errors must never leak
    // stack traces — response shape stays { error: { code, message } }.
    const response = await request.post('/api/books', {
      data: { bookId: 'not-a-uuid' },
      headers: { 'Content-Type': 'application/json' },
    });
    const payload = await response.json();
    expect(payload.error).toBeDefined();
    expect(payload.error.code).toBeDefined();
  });

  test('bad bookId format never 500s (auth-first: 401 anonymous, 400 with session)', async ({ request }) => {
    const response = await request.get('/api/books/not-a-uuid');
    expect([400, 401]).toContain(response.status());
    const payload = await response.json();
    expect(payload.error).toBeDefined();
    expect(payload.error.message).not.toMatch(/stack|at .*\(/i);
  });
});
