# BookVault 📚

**A personal digital library and AI reading companion.** Upload, organize, discover and read your PDF and EPUB books — then interrogate them with an AI assistant that has actually read them, and answers with page and chapter citations.

BookVault is a complete Next.js (App Router) application: Supabase PostgreSQL with Row Level Security, private file storage with signed URLs, PDF/EPUB readers, multi-source book discovery, and an OpenAI RAG pipeline (extract → chunk → embed → pgvector retrieval → cited answers).

> **Copyright note:** BookVault only downloads files that their source explicitly permits downloading (Project Gutenberg public-domain books). Google Books and Open Library results import as metadata + legitimate preview/borrow/purchase links. The AI companion only processes books in *your* vault.

---

## Feature overview

| Area | What works |
| --- | --- |
| **Dashboard** | Totals (library, reading, completed, hours), continue-reading cards with progress, recently added, recent-activity timeline, favourite collections |
| **Library** | Server-side pagination (60 per page + exact total), SQL-side status filtering, multi-file upload (PDF + EPUB, drag & drop), automatic metadata extraction (title/author/pages from file content), edit details, cover upload, delete with storage cleanup, search, filters (status / format / genre / author), sort (recent / title / author) |
| **Formats** | One book can hold several files (PDF *and* EPUB); private bucket objects, signed download links (10 min TTL) |
| **Discovery** | Parallel search across Google Books, Open Library and Project Gutenberg; compliant import (Gutenberg → real EPUB/PDF download into your vault; others → metadata + cover + links) |
| **Reader** | PDF: page nav, zoom, fullscreen, in-document search, page input. EPUB: TOC navigation, font size, line spacing, light/sepia/dark themes, text-selection highlights, bookmarks. Both: auto-saved position, resume on reopen, reading-time tracking |
| **Collections** | Many-to-many collections with favourites, create/edit/delete, manage membership |
| **Notes & bookmarks** | Page/CFI-anchored bookmarks, notes and colour highlights; global bookmarks page with search |
| **AI companion** | “Index for AI” pipeline (PDF.js/EPUB extraction → chunking → `jina-embeddings-v5-text-nano` via Jina AI → pgvector HNSW index), NVIDIA chat grounded in retrieved passages, citations `[1] Title — p. 12`, persistent chat history (search, rename, delete, reopen, auto-titles), streamed answers with citations, retry with duplicate protection, small-talk detection without vector search, book summaries, chapter summaries, quizzes, study notes, key lessons, passage explanation, whole-library scope |
| **PDF reader** | Single-page and continuous vertical scroll modes (continuous is the default), lazy page virtualization, snapshot cache for instant page revisits, table-of-contents navigation, staged loading indicators, zoom, full-text search, position restore |
| **Statistics** | Reading hours, daily streak, 14-day minutes chart with goal line, status donut, top genres/authors (all derived from real `reading_sessions` data) |
| **Settings** | Profile, daily goal, auto-index toggle, preferred PDF reading mode (continuous scroll / single page), theme (light/dark/system), service status |
| **Security** | Supabase Auth + middleware-protected routes, RLS on every table, private storage buckets, server-side API keys only, zod input validation, file type + magic-byte + size validation, ownership checks on every mutation, no internal error leakage |

## Tech stack

- **Next.js 14** (App Router, Route Handlers, Server Components) · TypeScript strict
- **Tailwind CSS** + **shadcn/ui**-style components (Radix primitives) + **Lucide** icons
- **Supabase**: PostgreSQL (with **pgvector**), Auth, Storage (private buckets), RLS
- **react-pdf** (PDF.js) for rendering + server-side text extraction
- **epub.js** for EPUB reading · **JSZip** for server-side EPUB parsing
- **OpenAI** (chat + embeddings) via server-only client
- **Playwright** for e2e and integration tests · **GitHub Actions** CI

## Quick start

```bash
# 1. Install (also copies the pdf.js worker into public/)
npm install

# 2. Configure environment
cp .env.example .env.local
#    → fill NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY
#    → (optional for AI) SUPABASE_SERVICE_ROLE_KEY, JINA_API_KEY (embeddings), NVIDIA_API_KEY (chat)
#    → verify both providers any time: npm run ai:probe

# 3. Create the database schema
supabase link --project-ref <your-project-ref>
supabase db push           # applies supabase/migrations/* in order
# or paste the migration files into the Supabase SQL editor, in order.

# 4. (optional) demo data
#    sign up in the app, put your user id into supabase/seed.sql, run it in the SQL editor

# 5. Run
npm run dev                # http://localhost:3000
```

### Required environment variables

| Variable | Where used | Required |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | everywhere (public) | ✅ |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | everywhere (public, RLS-protected) | ✅ |
| `SUPABASE_SERVICE_ROLE_KEY` | server routes only: AI ingestion storage access, discovery imports | needed for imports/AI |
| `JINA_API_KEY` | server routes only: embeddings (`jina-embeddings-v5-text-nano`) | needed for AI |
| `NVIDIA_API_KEY` | server routes only: chat completion (`API_KEY` / `OPENAI_API_KEY` remain honored as legacy aliases) | needed for AI |
| `NVIDIA_BASE_URL` | NVIDIA's OpenAI-compatible endpoint (default `https://integrate.api.nvidia.com/v1`) | — |
| `OPENAI_CHAT_MODEL` | chat model override (default `nvidia/nemotron-3.5-lightning-30b-a3b`) | — |
| `JINA_EMBEDDING_MODEL` / `JINA_EMBEDDING_DIMENSIONS` | embedding model + output dimensionality (defaults `jina-embeddings-v5-text-nano`, 768 — Matryoshka sizes 32–768) | — |
| `INGEST_CHUNK_SIZE` / `INGEST_CHUNK_OVERLAP` | ingestion chunking tuning (defaults 1200 / 150) | — |
| `GOOGLE_BOOKS_API_KEY` | optional, raises Google Books quota | — |

Never expose the service-role or provider keys with the `NEXT_PUBLIC_` prefix. All AI/storage operations run in Route Handlers and reach Supabase and the AI provider only from the server.

## Project structure

```
src/
  app/
    (auth)/            login, register
    auth/callback/     supabase code exchange
    (dashboard)/       dashboard, library, library/[bookId], discover,
                       collections, reader/[bookId], ai-assistant,
                       statistics, settings, currently-reading, bookmarks
    api/               books, books/[bookId] (+file, cover), discover(+import),
                       collections(+[id]/books), reading-progress, bookmarks,
                       notes, profile, stats, ai/(chat, action, ingest, status),
                       health
  components/          ui/ (shadcn-style), dashboard/, library/, reader/,
                       discovery/, collections/, ai/, settings/, shared/
  lib/                 supabase/ (client, server, admin, middleware),
                       books/ (formats, metadata, pdf-text, epub-text),
                       ai/ (openai, embeddings, chunking, prompts, rag),
                       validation/ (zod schemas), api.ts, utils.ts
  services/            books, storage, progress, bookmarks, notes,
                       collections, stats, discovery, ai, profile
  hooks/               use-debounce, use-reading-tracker, use-signed-cover
  types/               database.types.ts (Database), index.ts, epubjs.d.ts
supabase/
  migrations/          0001 schema (tables, RLS, indexes, RPCs, pgvector)
                       0002 storage buckets + object policies
  seed.sql             optional demo library
tests/
  e2e/                 auth.spec.ts, library.spec.ts (+helpers)
  integration/         api.spec.ts
scripts/               copy-pdf-worker.mjs (postinstall)
.github/workflows/     ci.yml (typecheck, build, playwright)
```

## How the AI pipeline works

1. **Index for AI** (`POST /api/ai/ingest`) downloads the book file from your private bucket, extracts text (PDF.js per-page / EPUB spine chapters), splits it into ~1200-char overlapping chunks (tunable via `INGEST_CHUNK_SIZE` / `INGEST_CHUNK_OVERLAP`), embeds them with Jina AI's `jina-embeddings-v5-text-nano` (`retrieval.passage` task, 768-d, adaptive batching with Retry-After-aware retries and live job progress), validates every vector, and stores rows in `book_chunks` (pgvector, HNSW cosine index) stamped with the producing model. Progress is tracked in `ingestion_jobs`; each stage is logged server-side.
2. **Questions** (`POST /api/ai/chat`) embed the question with the same model, `retrieval.query` task and dimensionality — greetings and small talk skip retrieval entirely, and with a `conversationId` the exchange is persisted to `ai_conversations` / `ai_messages` (RLS-protected chat history). then run the `match_book_chunks` RPC (security invoker → RLS applies, and the `embedding_model` guard skips vectors from other models) to fetch the closest passages across one book or the whole library, then NVIDIA chat answers with a strict “cite as [n]” prompt. Citations carry book title + page or chapter, and the UI renders them as chips. Empty retrieval returns a helpful message, not an error.
3. **Actions** (`POST /api/ai/action`) provide summaries, chapter summaries, quizzes, study notes and key lessons from a stratified sample of the indexed text, always with citations.

Without `JINA_API_KEY` / `NVIDIA_API_KEY` the rest of the app keeps working; AI endpoints return a clear “not configured” response and the UI explains what to set.

## Testing

```bash
npm test                                            # unit tests — Jina/NVIDIA mocked, no keys needed
npx playwright test --grep-invert @requires-backend   # smoke + API guards (no backend)
E2E_SUPABASE_URL=… E2E_SUPABASE_ANON_KEY=… \
  npx playwright test                                 # full flows incl. AI (add E2E_API_KEY)
```

- Smoke tests: auth redirects, auth pages render, health endpoint.
- API guards: every protected endpoint rejects anonymous calls with a well-formed 401.
- Full flows (`@requires-backend`): registration/login round-trip, real EPUB upload (generated in-test), metadata extraction assertions, invalid-file rejection, edit/filter/delete, reading progress persistence, bookmarks, collections, discovery search, and the AI ingest→chat pipeline (`@requires-openai`).

Use a throwaway Supabase project for tests. Email confirmation must be disabled on that project for the UI registration flow.

## Deployment

See [DEPLOYMENT.md](./DEPLOYMENT.md) for Vercel + Supabase + GitHub Actions, step by step.

## Security notes

- Every table enables RLS with `auth.uid() = user_id` policies; the vector-search RPC is `security invoker`, so embeddings respect ownership too.
- Storage objects live under `<auth.uid()>/…` paths and are served only via short-lived signed URLs after an ownership check.
- Uploads are validated three ways: extension/MIME, magic bytes (`%PDF-`, EPUB mimetype entry), and a 50 MB size cap. Storage buckets enforce MIME allow-lists and size limits as well.
- All request bodies and query strings are parsed with zod; errors return `{ error: { code, message } }` — never stack traces or driver messages.
- `SUPABASE_SERVICE_ROLE_KEY` is used only in server code after an explicit ownership check (never shipped to the client bundle).

## Honest limitations

- AI ingestion runs synchronously in the request; very large books may hit serverless time limits (Vercel `maxDuration = 300` is set; longer books are better processed locally with `npm run dev` or split files).
- Scanned PDFs without a text layer cannot be extracted (clear error message).
- EPUB `locations` generation is approximate for percentage progress; CFI is the resume source of truth.
- Discovery availability flags depend on the upstream catalogues' own APIs.
