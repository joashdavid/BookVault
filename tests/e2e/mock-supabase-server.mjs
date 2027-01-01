/**
 * QA MOCK SUPABASE — a tiny stand-in for a real Supabase project so the
 * authenticated dashboard/discover pages can be rendered end-to-end in
 * Playwright without a backend.
 *
 * Serves on 127.0.0.1:54321 (the default NEXT_PUBLIC_SUPABASE_URL the
 * Playwright webServer injects). Handles:
 *   • GoTrue:      GET /auth/v1/user, POST /auth/v1/token?grant_type=refresh_token
 *   • PostgREST:   GET /rest/v1/<table>  (canned rows, embedded resources,
 *                  Prefer: count=exact → Content-Range)
 *   • Storage:     POST /storage/v1/object/sign/...
 *   • RPC:         POST /rest/v1/rpc/...
 *
 * Session cookie contract (must match @supabase/ssr defaults):
 *   name   = sb-localhost-auth-token   (sb-<hostname.split('.')[0]>-auth-token)
 *   value  = base64url(JSON.stringify(session))
 *
 * Dev/QA only — never imported by application code.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.MOCK_SUPABASE_PORT ?? 54321);

const USER = {
  id: '00000000-0000-4000-8000-0000000000aa',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'qa@bookvault.test',
  email_confirmed_at: '2025-01-01T00:00:00Z',
  phone: '',
  confirmed_at: '2025-01-01T00:00:00Z',
  last_sign_in_at: '2025-12-20T08:00:00Z',
  app_metadata: { provider: 'email', providers: ['email'] },
  user_metadata: { display_name: 'QA Reader' },
  identities: [],
  created_at: '2025-01-01T00:00:00Z',
  updated_at: '2025-12-20T08:00:00Z',
};

const SESSION = {
  access_token: 'mock-access-token',
  refresh_token: 'mock-refresh-token',
  token_type: 'bearer',
  expires_in: 60 * 60 * 24 * 365,
  expires_at: Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365,
  user: USER,
};

// ── Canned library data ─────────────────────────────────────────────────────
const BOOKS = [
  { id: 'b-01', title: 'No More Mr. Nice Guy!', author: 'Robert A. Glover', category: 'Self-help', source: 'upload', page_count: 219 },
  { id: 'b-02', title: 'Ask and It Is Given', author: 'Esther Hicks', category: 'Self-help', source: 'upload', page_count: 240 },
  { id: 'b-03', title: 'Iron Gold', author: 'Pierce Brown', category: 'Fiction', source: 'upload', page_count: 512 },
  { id: 'b-04', title: 'The Metamorphosis', author: 'Franz Kafka', category: 'Fiction', source: 'gutenberg', page_count: 74 },
  { id: 'b-05', title: 'Meditations', author: 'Marcus Aurelius', category: 'Philosophy', source: 'gutenberg', page_count: 254 },
  { id: 'b-06', title: 'Deep Work', author: 'Cal Newport', category: 'Productivity', source: 'upload', page_count: 296 },
  { id: 'b-07', title: 'Crime and Punishment', author: 'Fyodor Dostoevsky', category: 'Fiction', source: 'gutenberg', page_count: 545 },
  { id: 'b-08', title: 'Atomic Habits', author: 'James Clear', category: 'Self-help', source: 'upload', page_count: 320 },
  { id: 'b-09', title: 'The Pragmatic Programmer', author: 'Andrew Hunt', category: 'Technology', source: 'upload', page_count: 352 },
  { id: 'b-10', title: 'Sapiens', author: 'Yuval Noah Harari', category: 'History', source: 'upload', page_count: 498 },
  { id: 'b-11', title: 'Project Hail Mary', author: 'Andy Weir', category: 'Fiction', source: 'upload', page_count: 476 },
  { id: 'b-12', title: 'The Richest Man in Babylon', author: 'George S. Clason', category: 'Finance', source: 'gutenberg', page_count: 194 },
].map((book, index) => ({
  user_id: USER.id,
  description: null,
  isbn: null,
  publisher: null,
  published_date: null,
  language: 'en',
  word_count: 80000,
  cover_path: null,
  created_at: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
  updated_at: new Date(Date.now() - (index + 1) * 86_400_000).toISOString(),
  ...book,
}));

// A readable PDF served for every book (the bundled stress fixture, 220 pages
// of mixed ratios) so the REAL reader page can be exercised end-to-end.
const FIXTURE_PDF = new URL('../../public/test-fixtures/stress-220.pdf', import.meta.url).pathname;

const PROGRESS = [
  { book: 'b-01', status: 'reading', percent: 4, seconds: 900, lastReadDays: 1 },
  { book: 'b-02', status: 'reading', percent: 5, seconds: 1200, lastReadDays: 2 },
  { book: 'b-03', status: 'reading', percent: 3, seconds: 450, lastReadDays: 3 },
  { book: 'b-06', status: 'reading', percent: 16, seconds: 2400, lastReadDays: 4 },
  { book: 'b-11', status: 'reading', percent: 3, seconds: 300, lastReadDays: 5 },
  { book: 'b-12', status: 'reading', percent: 8, seconds: 600, lastReadDays: 6 },
  { book: 'b-04', status: 'completed', percent: 100, seconds: 3600, lastReadDays: 20 },
];

const progressRows = PROGRESS.map((entry, index) => {
  const book = BOOKS.find((b) => b.id === entry.book);
  return {
    book_id: entry.book,
    user_id: USER.id,
    book_file_id: `f-${entry.book}`,
    status: entry.status,
    progress_percent: entry.percent,
    position: { type: 'pdf', page: Math.max(1, Math.round((entry.percent / 100) * (book?.page_count ?? 100))) },
    total_reading_seconds: entry.seconds,
    last_read_at: new Date(Date.now() - entry.lastReadDays * 86_400_000).toISOString(),
    completed_at: entry.status === 'completed' ? new Date(Date.now() - entry.lastReadDays * 86_400_000).toISOString() : null,
    created_at: new Date(Date.now() - (entry.lastReadDays + 5) * 86_400_000).toISOString(),
    updated_at: new Date(Date.now() - entry.lastReadDays * 86_400_000).toISOString(),
    _index: index,
    books: { title: book?.title ?? 'Unknown book' },
  };
});

const BOOK_FILES = BOOKS.map((book) => ({
  id: `f-${book.id}`,
  book_id: book.id,
  user_id: USER.id,
  storage_path: `${USER.id}/${book.id}/file.pdf`,
  format: book.source === 'gutenberg' ? 'epub' : 'pdf',
  file_size_bytes: 261_962,
  page_count: book.page_count,
  word_count: 80_000,
  created_at: book.created_at,
}));

const bookmarksRows = [
  { id: 'bm-1', book_id: 'b-01', label: 'Chapter 3 — the pattern', created_at: new Date(Date.now() - 2 * 86_400_000).toISOString(), books: { title: 'No More Mr. Nice Guy!' } },
  { id: 'bm-2', book_id: 'b-06', label: 'Rule #1', created_at: new Date(Date.now() - 5 * 86_400_000).toISOString(), books: { title: 'Deep Work' } },
];

const notesRows = [
  { id: 'n-1', book_id: 'b-02', content: 'Gratitude list every morning — revisit this exercise.', created_at: new Date(Date.now() - 1 * 86_400_000).toISOString(), books: { title: 'Ask and It Is Given' } },
];

const COLLECTIONS = [
  { id: 'c-1', user_id: USER.id, name: 'Growth', description: 'Mindset and habits', is_favorite: true, created_at: '2025-06-01T00:00:00Z' },
  { id: 'c-2', user_id: USER.id, name: 'Fiction shelf', description: 'Evening reads', is_favorite: false, created_at: '2025-07-01T00:00:00Z' },
];

const collectionBooksRows = [
  { collection_id: 'c-1', book_id: 'b-01', added_at: '2025-06-02T00:00:00Z', books: { id: 'b-01', title: 'No More Mr. Nice Guy!', cover_path: null } },
  { collection_id: 'c-1', book_id: 'b-08', added_at: '2025-06-03T00:00:00Z', books: { id: 'b-08', title: 'Atomic Habits', cover_path: null } },
  { collection_id: 'c-1', book_id: 'b-06', added_at: '2025-06-04T00:00:00Z', books: { id: 'b-06', title: 'Deep Work', cover_path: null } },
  { collection_id: 'c-2', book_id: 'b-03', added_at: '2025-07-02T00:00:00Z', books: { id: 'b-03', title: 'Iron Gold', cover_path: null } },
  { collection_id: 'c-2', book_id: 'b-07', added_at: '2025-07-03T00:00:00Z', books: { id: 'b-07', title: 'Crime and Punishment', cover_path: null } },
];

const PROFILES = [
  {
    id: USER.id,
    email: USER.email,
    display_name: 'QA Reader',
    reading_mode: 'continuous',
    daily_reading_goal_minutes: 30,
    created_at: '2025-01-01T00:00:00Z',
    updated_at: '2025-12-01T00:00:00Z',
  },
];

const PROFILE_ROW = PROFILES[0];

// ── Embedded-resource shaping ────────────────────────────────────────────────
function bookWithEmbeds(select, searchParams) {
  const rows = BOOKS.map((book) => {
    const row = { ...book };
    const wantsFiles = select.includes('book_files');
    const wantsProgress = select.includes('reading_progress');
    const inner = select.includes('reading_progress!inner');
    if (wantsFiles) {
      row.book_files = [
        { id: `f-${book.id}`, book_id: book.id, user_id: USER.id, storage_path: `${USER.id}/${book.id}/file.pdf`, format: book.source === 'gutenberg' ? 'epub' : 'pdf', file_size_bytes: 1_200_000, page_count: book.page_count, word_count: 80000, created_at: book.created_at },
      ];
    }
    if (wantsProgress || inner) {
      const progress = progressRows.filter((p) => p.book_id === book.id);
      row.reading_progress = progress.length > 0 ? progress : [];
      if (inner && progress.length === 0) return null; // !inner → exclude
    }
    return row;
  }).filter(Boolean);

  // Embedded filters supabase-js may add: reading_progress.status=eq.reading
  for (const [key, value] of searchParams) {
    const match = /^(eq|neq)\.(.+)$/.exec(value);
    if (!match) continue;
    const [, op, expected] = match;
    if (key === 'reading_progress.status' && key.includes('reading_progress.status')) {
      return rows.filter((row) =>
        (row.reading_progress ?? []).some((p) => (op === 'eq' ? p.status === expected : p.status !== expected))
      );
    }
  }
  return rows;
}

function shapeForTable(table, searchParams) {
  const select = searchParams.get('select') ?? '*';
  function shapeRaw() {
    switch (table) {
      case 'books':
        return bookWithEmbeds(select, searchParams);
      case 'book_files':
        return BOOK_FILES;
      case 'reading_progress':
        return progressRows.map((row) => {
          if (!select.includes('books')) return { ...row, books: undefined };
          return row;
        });
      case 'bookmarks':
        return bookmarksRows;
      case 'book_notes':
        return notesRows;
      case 'collections':
        return COLLECTIONS;
      case 'collection_books':
        return collectionBooksRows;
      case 'profiles':
        return [PROFILE_ROW];
      case 'ingestion_jobs':
        return [];
      case 'book_chunks':
        return [];
      default:
        return [];
    }
  }
  let rows = shapeRaw();

  // Minimal eq/neq filter support: id=eq.X / book_id=eq.X / user_id=eq.X ...
  const FILTERABLE = new Set(['id', 'book_id', 'user_id', 'collection_id', 'book_file_id', 'status', 'format']);
  for (const [key, value] of searchParams) {
    if (!FILTERABLE.has(key)) continue;
    const match = /^(eq|neq)\.(.+)$/.exec(value);
    if (!match) continue;
    const [, op, expected] = match;
    rows = op === 'eq'
      ? rows.filter((row) => String(row[key] ?? '') === expected)
      : rows.filter((row) => String(row[key] ?? '') !== expected);
  }
  return rows;
}

// ── HTTP server ──────────────────────────────────────────────────────────────
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  const path = url.pathname;
  const log = `${req.method} ${path}${url.search}`;
  if (!path.startsWith('/auth/v1/token')) console.log('[mock-supabase]', log);

  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Expose-Headers': 'Content-Range',
  };
  res.setHeader('Access-Control-Allow-Origin', cors['Access-Control-Allow-Origin']);
  res.setHeader('Access-Control-Allow-Headers', cors['Access-Control-Allow-Headers']);
  res.setHeader('Access-Control-Allow-Methods', cors['Access-Control-Allow-Methods']);
  res.setHeader('Access-Control-Expose-Headers', cors['Access-Control-Expose-Headers']);

  if (req.method === 'OPTIONS') {
    res.writeHead(204).end();
    return;
  }

  const json = (body, status = 200, extraHeaders = {}) => {
    const payload = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
    res.end(payload);
  };

  // GoTrue
  if (path === '/auth/v1/user' && req.method === 'GET') {
    return json(USER);
  }
  if (path === '/auth/v1/token' && req.method === 'POST') {
    return json(SESSION);
  }
  if (path.startsWith('/auth/v1/')) {
    return json({ error: 'not_implemented', message: 'mock covers user/token only' }, 400);
  }

  // Storage signing — storage-js reads `signedURL` (a path relative to the
  // storage ROOT, i.e. without the /storage/v1 prefix) and resolves it.
  if (path.startsWith('/storage/v1/object/sign/')) {
    return json({ signedURL: `${path.replace('/storage/v1/object/sign', '/object')}?token=mock`, token: 'mock' });
  }
  // Storage objects: stream the stress fixture for any book-files object.
  if (path.startsWith('/storage/v1/object/book-files/') && req.method === 'GET') {
    const fs = await import('node:fs');
    const pdf = fs.readFileSync(FIXTURE_PDF);
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': String(pdf.length),
      'Access-Control-Allow-Origin': '*',
    });
    res.end(pdf);
    return;
  }
  if (path.startsWith('/storage/v1/')) {
    return json({ error: 'mock storage has no objects' }, 404);
  }

  // PostgREST
  if (path.startsWith('/rest/v1/')) {
    const rest = path.slice('/rest/v1/'.length);
    if (rest.startsWith('rpc/')) return json({});

    const prefer = String(req.headers.prefer ?? '');
    const wantsCount = prefer.includes('count=exact');
    const rows = shapeForTable(rest.split('?')[0], url.searchParams);

    if (wantsCount) {
      // head/count requests read the total from Content-Range.
      return json(rows, 200, { 'Content-Range': `0-0/${rows.length || BOOKS.length}` });
    }
    // .single()/.maybeSingle() ask PostgREST for a JSON object via Accept.
    const accept = String(req.headers.accept ?? '');
    if (accept.includes('vnd.pgrst.object')) {
      return json(rows[0] ?? null);
    }
    return json(rows);
  }

  json({ error: 'unmocked', path }, 404);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.log('[mock-supabase] port in use — assuming another worker started it');
    return;
  }
  throw error;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-supabase] listening on http://127.0.0.1:${PORT}`);
});
