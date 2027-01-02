import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createClient as createSupabaseClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Runtime proof for the library status/format filters.
 *
 * `listBooks` / `countBooks` are exercised against an in-process PostgREST
 * mock (real supabase-js → real HTTP) implementing the VERIFIED PostgREST
 * ≥ v12 semantics (Plan.hs / QueryBuilder.hs / SqlFragment.hs, v12.2.3):
 *   - filters on embedded resources resolve against the SELECT tree — an
 *     embed referenced by a filter must appear in `select=`;
 *   - a bare `embed.col=op.v` filter only TRIMS the embedded rows;
 *   - an `!inner` hint on the embed restricts parents to those with ≥1
 *     matching embedded row (INNER JOIN LATERAL … ON agg IS NOT NULL on
 *     reads; EXISTS on `count=exact` queries);
 *   - `embed=is.null` / `embed=not.is.null` are evaluated against the
 *     FILTERED embed (NOT EXISTS / EXISTS on counts).
 *
 * Seed mirrors a real library: mixed pdf/epub files, reading/completed
 * progress rows, and never-opened books (no progress row).
 */

const holder = vi.hoisted(() => ({ client: null as SupabaseClient | null }));

vi.mock('@/lib/supabase/server', () => ({
  createClient: () => holder.client,
}));

import { countBooks, listBooks, type BookListFilters } from '@/services/books.service';

// ── seed ─────────────────────────────────────────────────────────────────────

interface SeedBook {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  formats: ('pdf' | 'epub')[];
  status: 'reading' | 'completed' | null; // null → no progress row
  progress_percent: number;
}

const SEED: SeedBook[] = [
  { id: 'b01', title: 'Clean Code', author: 'Robert C. Martin', category: 'Programming', formats: ['pdf'], status: 'reading', progress_percent: 42 },
  { id: 'b02', title: 'The Pragmatic Programmer', author: 'Andrew Hunt', category: 'Programming', formats: ['epub'], status: 'reading', progress_percent: 17 },
  { id: 'b03', title: 'Refactoring', author: 'Martin Fowler', category: 'Programming', formats: ['pdf', 'epub'], status: 'completed', progress_percent: 100 },
  { id: 'b04', title: 'Domain-Driven Design', author: 'Eric Evans', category: 'Programming', formats: ['pdf'], status: 'completed', progress_percent: 100 },
  { id: 'b05', title: 'Design Patterns', author: 'Erich Gamma', category: 'Programming', formats: ['epub'], status: null, progress_percent: 0 },
  { id: 'b06', title: 'Clean Architecture', author: 'Robert C. Martin', category: 'Programming', formats: ['pdf'], status: null, progress_percent: 0 },
  { id: 'b07', title: 'The Mythical Man-Month', author: 'Frederick Brooks', category: 'Management', formats: ['pdf'], status: null, progress_percent: 0 },
  { id: 'b08', title: 'Peopleware', author: 'Tom DeMarco', category: 'Management', formats: ['epub'], status: null, progress_percent: 0 },
  { id: 'b09', title: 'Hooked', author: 'Nir Eyal', category: 'Business', formats: ['epub'], status: null, progress_percent: 0 },
  { id: 'b10', title: 'Zero to One', author: 'Peter Thiel', category: 'Business', formats: ['pdf', 'epub'], status: null, progress_percent: 0 },
];

// Newest first (listBooks default sort=recent → created_at desc).
const CREATED_AT = (i: number) => new Date(Date.UTC(2026, 0, 1) - i * 86_400_000).toISOString();

// ── mock PostgREST ───────────────────────────────────────────────────────────

type Op = { col: string; op: string; value: string };

function parseCondition(raw: string): Op {
  const dot = raw.indexOf('.');
  const col = raw.slice(0, dot);
  const rest = raw.slice(dot + 1);
  const dot2 = rest.indexOf('.');
  return { col, op: rest.slice(0, dot2), value: rest.slice(dot2 + 1) };
}

function matchesChild(child: Record<string, unknown>, op: Op): boolean {
  const left = child[op.col];
  switch (op.op) {
    case 'eq':
      return String(left) === op.value;
    case 'ilike': {
      const pattern = op.value.split('%').filter(Boolean).join('');
      return String(left ?? '').toLowerCase().includes(pattern.toLowerCase());
    }
    case 'in': {
      const values = op.value.replace(/^\(/, '').replace(/\)$/, '').split(',');
      return values.includes(String(left));
    }
    default:
      return false;
  }
}

interface WireRow {
  id: string;
  title: string;
  author: string | null;
  category: string | null;
  cover_path: string | null;
  source: string;
  page_count: number | null;
  created_at: string;
}

function buildRows() {
  return SEED.map((book, i) => ({
    id: book.id,
    user_id: '00000000-0000-4000-8000-00000000dead',
    title: book.title,
    author: book.author,
    category: book.category,
    cover_path: null,
    source: 'upload',
    page_count: null,
    created_at: CREATED_AT(i),
    book_files: book.formats.map((format) => ({ id: `${book.id}-${format}`, format, file_size_bytes: 1024 })),
    reading_progress:
      book.status === null
        ? []
        : [{ id: `${book.id}-p`, status: book.status, progress_percent: book.progress_percent, last_read_at: '2026-01-05T00:00:00Z' }],
  }));
}

let server: Server | null = null;
const captured: { path: string; params: Record<string, string> }[] = [];

async function startMock(): Promise<string> {
  return new Promise((resolve) => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url ?? '/', 'http://mock');
      const params = Object.fromEntries(url.searchParams.entries());
      if (url.pathname.endsWith('/books')) {
        captured.push({ path: url.pathname, params });
        handleBooks(req, res, params);
        return;
      }
      res.statusCode = 404;
      res.end(JSON.stringify({ message: `mock: unknown path ${url.pathname}` }));
    });
    server.listen(0, '127.0.0.1', () => {
      resolve(`http://127.0.0.1:${(server!.address() as AddressInfo).port}`);
    });
  });
}

function handleBooks(req: IncomingMessage, res: ServerResponse, params: Record<string, string>) {
  const rows = buildRows();

  // Parse select: parent cols + embeds `name(cols)`.
  const selectRaw = params.select ?? '*';
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of selectRaw) {
    if (ch === '(') depth += 1;
    if (ch === ')') depth -= 1;
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  const parentCols = parts.filter((p) => !p.includes('(')).map((p) => p.replace(/^[\w]+:/, ''));
  const embeds = new Map<string, { cols: string[]; inner: boolean }>();
  for (const p of parts) {
    const m = p.match(/^([\w]+)(!inner)?:?(\w*)\((.*)\)$/);
    if (m) {
      embeds.set(m[3] || m[1], {
        cols: m[4].split(',').map((s) => s.trim()).filter(Boolean),
        inner: Boolean(m[2]),
      });
    }
  }

  // Classify filters.
  const topFilters: Op[] = [];
  const embedColFilters = new Map<string, Op[]>();
  const embedNullFilters = new Map<string, boolean>(); // embed → isNull (true) / notIsZero (false)
  let orConditions: Op[] | null = null;
  for (const [key, value] of Object.entries(params)) {
    if (key === 'select' || key === 'order' || key === 'offset' || key === 'limit') continue;
    if (key === 'or') {
      orConditions = value.replace(/^\(/, '').replace(/\)$/, '').split(',').map(parseCondition);
      continue;
    }
    if (key.includes('.')) {
      const dot = key.indexOf('.');
      const embed = key.slice(0, dot);
      const col = key.slice(dot + 1);
      if (!col) continue;
      const list = embedColFilters.get(embed) ?? [];
      list.push(parseCondition(`${col}.${value}`));
      embedColFilters.set(embed, list);
      continue;
    }
    // `embed=is.null` / `embed=not.is.null`
    if (value === 'is.null' || value === 'not.is.null') {
      embedNullFilters.set(key, value === 'is.null');
      continue;
    }
    topFilters.push(parseCondition(`${key}.${value}`));
  }

  const parentMatches = (row: (typeof rows)[number]): boolean => {
    for (const f of topFilters) {
      if (!matchesChild(row as unknown as Record<string, unknown>, f)) return false;
    }
    if (orConditions) {
      const ok = orConditions.some((f) => matchesChild(row as unknown as Record<string, unknown>, f));
      if (!ok) return false;
    }
    for (const [embed, filters] of embedColFilters) {
      const children = (row as unknown as { [k: string]: Record<string, unknown>[] })[embed] ?? [];
      const filtered = children.filter((child) => filters.every((f) => matchesChild(child, f)));
      // Store for projection: filtered children (also drive !inner and anti-joins).
      (row as unknown as { [k: string]: Record<string, unknown>[] })[`__filtered_${embed}`] = filtered;
    }
    for (const [embed, spec] of embeds) {
      // `!inner` select hint → semi-join: parent must keep ≥1 filtered child.
      if (!spec.inner) continue;
      const filtered = embedColFilters.has(embed)
        ? ((row as unknown as Record<string, unknown>)[`__filtered_${embed}`] as Record<string, unknown>[])
        : ((row as unknown as Record<string, unknown>)[embed] as Record<string, unknown>[]) ?? [];
      if (filtered.length === 0) return false;
    }
    for (const [embed, isNull] of embedNullFilters) {
      // Anti-join evaluated against the FILTERED embed (PostgREST docs).
      const filtered = embedColFilters.has(embed)
        ? ((row as unknown as Record<string, unknown>)[`__filtered_${embed}`] as Record<string, unknown>[])
        : ((row as unknown as Record<string, unknown>)[embed] as Record<string, unknown>[]) ?? [];
      if (isNull && filtered.length !== 0) return false;
      if (!isNull && filtered.length === 0) return false;
    }
    return true;
  };

  const matching = rows.filter(parentMatches);

  // HEAD + count=exact → Content-Range total only.
  const prefer = String(req.headers.prefer ?? '');
  if (req.method === 'HEAD') {
    res.statusCode = 200;
    res.setHeader('Content-Range', `*/${matching.length}`);
    res.end();
    return;
  }

  // Order (col.dir[.nullslast]) → offset/limit.
  let ordered = matching;
  const order = params.order;
  if (order) {
    const [col, dir, ...qualifiers] = order.split('.');
    const nullsLast = qualifiers.includes('nullslast');
    const factor = dir === 'desc' ? -1 : 1;
    ordered = [...matching].sort((a, b) => {
      const av = (a as unknown as Record<string, unknown>)[col];
      const bv = (b as unknown as Record<string, unknown>)[col];
      if (av === null || av === undefined) return nullsLast ? 1 : -1;
      if (bv === null || bv === undefined) return nullsLast ? -1 : 1;
      return String(av).localeCompare(String(bv)) * factor;
    });
  }

  const offset = Number(params.offset ?? 0);
  const limit = params.limit ? Number(params.limit) : null;
  const page = limit !== null ? ordered.slice(offset, offset + limit) : ordered.slice(offset);

  // Project rows.
  const body = page.map((row) => {
    const record = row as unknown as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const col of parentCols) out[col] = record[col];
    for (const [embed, spec] of embeds) {
      const source = embedColFilters.has(embed)
        ? (record[`__filtered_${embed}`] as Record<string, unknown>[])
        : (record[embed] as Record<string, unknown>[]);
      out[embed] = (source ?? []).map((child) => {
        if (!spec.cols.includes('*')) {
          const projected: Record<string, unknown> = {};
          for (const c of spec.cols) projected[c] = child[c];
          return projected;
        }
        return child;
      });
    }
    return out;
  });

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

afterAll(async () => {
  await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
});

beforeAll(async () => {
  const url = await startMock();
  holder.client = createSupabaseClient(url, 'test-anon-key');
});

// ── helpers ──────────────────────────────────────────────────────────────────

async function listIds(filters: BookListFilters): Promise<string[]> {
  const items = await listBooks(filters);
  return items.map((item) => item.id);
}

const ids = (...expected: string[]) => expected;

/** supabase-js normalizes the select param (strips whitespace) before sending. */
const wireSelect = (params: Record<string, string>): string =>
  (params.select ?? '').replace(/\s+/g, '');

// ── tests ────────────────────────────────────────────────────────────────────

describe('listBooks filters (runtime, mock PostgREST)', () => {
  test('no filter → every book, newest first', async () => {
    expect(await listIds({ sort: 'recent' })).toEqual(ids('b01', 'b02', 'b03', 'b04', 'b05', 'b06', 'b07', 'b08', 'b09', 'b10'));
  });

  test('format=pdf → only books carrying a pdf file', async () => {
    expect(await listIds({ format: 'pdf', sort: 'recent' })).toEqual(ids('b01', 'b03', 'b04', 'b06', 'b07', 'b10'));
    const items = await listBooks({ format: 'pdf' });
    for (const item of items) expect(item.formats).toContain('pdf');
  });

  test('format=epub → only books carrying an epub file', async () => {
    expect(await listIds({ format: 'epub', sort: 'recent' })).toEqual(ids('b02', 'b03', 'b05', 'b08', 'b09', 'b10'));
  });

  test('status=reading → only reading books', async () => {
    expect(await listIds({ status: 'reading', sort: 'recent' })).toEqual(ids('b01', 'b02'));
  });

  test('status=completed → only completed books', async () => {
    expect(await listIds({ status: 'completed', sort: 'recent' })).toEqual(ids('b03', 'b04'));
  });

  test('status=not_started → never-opened books, SQL-side', async () => {
    expect(await listIds({ status: 'not_started', sort: 'recent' })).toEqual(ids('b05', 'b06', 'b07', 'b08', 'b09', 'b10'));
  });

  test('not_started uses the documented anti-join on the wire, with the embed in the select', async () => {
    captured.length = 0;
    await listBooks({ status: 'not_started' });
    const req = captured.at(-1);
    expect(req).toBeDefined();
    expect(req!.params['reading_progress.status']).toBe('in.(reading,completed)');
    expect(req!.params['reading_progress']).toBe('is.null');
    // The anti-join resolves against the SELECT tree — the embed must be present.
    expect(wireSelect(req!.params)).toContain('reading_progress(status,progress_percent,last_read_at)');
  });

  test('format filter restricts parents via the !inner hint on book_files', async () => {
    captured.length = 0;
    await listBooks({ format: 'pdf' });
    const req = captured.at(-1);
    expect(req).toBeDefined();
    expect(req!.params['book_files.format']).toBe('eq.pdf');
    expect(wireSelect(req!.params)).toContain('book_files!inner(id,format,file_size_bytes)');
    // The old `book_files=not.is.null` hint must be gone: with no embed in a
    // count query's select it degrades into a filter on a phantom column and
    // fails the whole request.
    expect(req!.params['book_files']).toBeUndefined();
  });

  test('reading/completed restrict parents via the !inner hint on reading_progress', async () => {
    captured.length = 0;
    await listBooks({ status: 'reading' });
    const req = captured.at(-1);
    expect(req).toBeDefined();
    expect(req!.params['reading_progress.status']).toBe('eq.reading');
    expect(wireSelect(req!.params)).toContain('reading_progress!inner(status,progress_percent,last_read_at)');
    expect(req!.params['reading_progress']).toBeUndefined();

    captured.length = 0;
    await listBooks({ status: 'completed' });
    const req2 = captured.at(-1);
    expect(req2!.params['reading_progress.status']).toBe('eq.completed');
    expect(wireSelect(req2!.params)).toContain('reading_progress!inner(status,progress_percent,last_read_at)');
    expect(req2!.params['reading_progress']).toBeUndefined();
  });

  test('status=not_started keeps pagination server-side (no JS page filter)', async () => {
    // With a page size of 3 the first DB page is b01..b03 (all started).
    // A JS-side page filter would return [] here; SQL-side returns b05, b06, b07.
    expect(await listIds({ status: 'not_started', limit: 3, sort: 'recent' })).toEqual(ids('b05', 'b06', 'b07'));
    expect(await listIds({ status: 'not_started', limit: 3, offset: 2, sort: 'recent' })).toEqual(ids('b07', 'b08', 'b09'));
  });

  test('q search still works alongside', async () => {
    expect(await listIds({ q: 'clean', sort: 'recent' })).toEqual(ids('b01', 'b06'));
  });

  test('genre filter still works alongside', async () => {
    expect(await listIds({ genre: 'Management', sort: 'recent' })).toEqual(ids('b07', 'b08'));
  });

  test('combined: format + status', async () => {
    expect(await listIds({ format: 'pdf', status: 'not_started', sort: 'recent' })).toEqual(ids('b06', 'b07', 'b10'));
    expect(await listIds({ format: 'pdf', status: 'reading', sort: 'recent' })).toEqual(ids('b01'));
  });

  test('combined: format + genre', async () => {
    expect(await listIds({ format: 'epub', genre: 'Programming', sort: 'recent' })).toEqual(ids('b02', 'b03', 'b05'));
  });

  test('pagination inside a filtered set (format)', async () => {
    // pdf set in recent order: b01, b03, b04, b06, b07, b10
    expect(await listIds({ format: 'pdf', limit: 2, offset: 2, sort: 'recent' })).toEqual(ids('b04', 'b06'));
    expect(await listIds({ format: 'pdf', limit: 2, offset: 4, sort: 'recent' })).toEqual(ids('b07', 'b10'));
    expect(await listIds({ format: 'pdf', limit: 2, offset: 6, sort: 'recent' })).toEqual([]);
  });
});

describe('countBooks (runtime, mock PostgREST)', () => {
  test('no filters → full count', async () => {
    expect(await countBooks()).toBe(10);
  });

  test('count select always contains the embeds its filters reference', async () => {
    // PostgREST resolves embed filters against the SELECT tree: a referenced
    // embed missing from the count select degrades the hint into a filter on
    // a phantom column (PG 42703) — the "Could not count your library" bug.
    captured.length = 0;
    await countBooks({ format: 'pdf' });
    let req = captured.at(-1)!;
    expect(wireSelect(req.params)).toBe('id,book_files!inner(id)');
    expect(req.params['book_files.format']).toBe('eq.pdf');
    expect(req.params['book_files']).toBeUndefined();

    captured.length = 0;
    await countBooks({ status: 'reading' });
    req = captured.at(-1)!;
    expect(wireSelect(req.params)).toBe('id,reading_progress!inner(status)');
    expect(req.params['reading_progress.status']).toBe('eq.reading');

    captured.length = 0;
    await countBooks({ status: 'not_started' });
    req = captured.at(-1)!;
    expect(wireSelect(req.params)).toBe('id,reading_progress(status)');
    expect(req.params['reading_progress.status']).toBe('in.(reading,completed)');
    expect(req.params['reading_progress']).toBe('is.null');

    captured.length = 0;
    await countBooks();
    req = captured.at(-1)!;
    expect(wireSelect(req.params)).toBe('id');
  });

  test('format filters the count', async () => {
    expect(await countBooks({ format: 'pdf' })).toBe(6);
    expect(await countBooks({ format: 'epub' })).toBe(6);
  });

  test('status filters the count', async () => {
    expect(await countBooks({ status: 'reading' })).toBe(2);
    expect(await countBooks({ status: 'completed' })).toBe(2);
    expect(await countBooks({ status: 'not_started' })).toBe(6);
  });

  test('combined filters count consistently with listBooks', async () => {
    expect(await countBooks({ format: 'pdf', status: 'not_started' })).toBe(3);
    expect(await countBooks({ q: 'clean' })).toBe(2);
    expect(await countBooks({ genre: 'Management' })).toBe(2);
  });
});
