# Deploying BookVault

This guide takes you from zero to a live BookVault on **Vercel + Supabase**, with **GitHub Actions** CI. Total time: ~20 minutes.

---

## 1. Supabase project (database, auth, storage)

1. Create a project at [supabase.com](https://supabase.com) (any region close to your users).
2. **Database schema** — apply the migrations in order:
   ```bash
   npm install
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   ```
   or, without the CLI, paste these two files into **SQL Editor** (in this order):
   - `supabase/migrations/20250101000000_init.sql` — tables, indexes, RLS policies, pgvector extension, `upsert_reading_progress` + `match_book_chunks` RPCs, profile trigger
   - `supabase/migrations/20250101000001_storage.sql` — private `book-files` / `book-covers` buckets + object policies
3. **Authentication → Providers → Email**: enabled by default.
   - For production, configure SMTP (Auth → SMTP) so password-reset emails work.
   - If you keep *Confirm email* enabled, signups must click the emailed link, which lands on `/auth/callback` and is exchanged there. For the quickest local start you can disable email confirmation.
4. **Storage**: nothing manual — the migrations create both private buckets with MIME allow-lists (`application/pdf`, `application/epub+zip`, images for covers) and size caps.
5. Grab the keys: **Project Settings → API**
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` *(server-only secret)*

> pgvector is pre-installed on all Supabase projects; the migration enables it.

## 2. AI providers (AI companion — optional but recommended)

BookVault uses two independent server-side providers:

- **Chat completion — NVIDIA** (reasoning control): reasoning hybrids like Nemotron spend the token budget on hidden `<think>` output unless disabled — BookVault always sends `chat_template_kwargs: { enable_thinking: false }` (forwarded verbatim in the request body via the OpenAI SDK's `extra_body` passthrough) with `OPENAI_CHAT_MAX_TOKENS` (default 4096; RAG answers 2048, quick actions 2048, small talk 600). Empty completions are rejected server-side with finish-reason/usage diagnostics before anything is persisted; streamed answers are validated the same way (`npm run ai:probe` verifies non-empty answers, finish_reason and usage against your key). Set `NVIDIA_ENABLE_THINKING=true` only if you specifically want visible reasoning-style output.

**Ingestion errors are stage-aware**: a failed index run now returns a typed error naming the exact stage (download, extraction, chunking, embedding, database, verification) — e.g. "PDF text extraction failed" instead of a generic 500 — and the same sanitized message is stored on the ingestion job row for the UI. Server logs include job/book IDs, stage, duration, chunk/vector/insert counts (never content or keys). The chat-history migration (20250105000000) is idempotent and safe to replay on existing projects.

**Embeddings — Jina AI** (replaced Gemini, whose free tier rate-limited indexing): create a key at [jina.ai](https://jina.ai/manager/) and set `JINA_API_KEY`. Embeddings use `jina-embeddings-v5-text-nano` (`JINA_EMBEDDING_MODEL`) with `JINA_EMBEDDING_DIMENSIONS=768` (Matryoshka sizes 32/64/128/256/512/768 — changing the dimension requires changing the `vector(768)` column and a full re-index). The pipeline batches adaptively (64 → smaller on HTTP 429), honours `Retry-After`, and reports per-batch job progress. Model licence: CC-BY-NC-4.0 — fine for personal use, review before commercial deployment.
- **Chat completion — NVIDIA** (unchanged): set `NVIDIA_API_KEY` (legacy `API_KEY` / `OPENAI_API_KEY` still honored). `NVIDIA_BASE_URL` defaults to `https://integrate.api.nvidia.com/v1`; chat model override via `OPENAI_CHAT_MODEL` (default `nvidia/nemotron-3.5-lightning-30b-a3b`).

Both keys are server-only (never `NEXT_PUBLIC_*`). Verify both providers, keys and models in one shot: `npm run ai:probe`. The unit test suite mocks both providers and runs without any keys.

**Re-indexing strategy:** embeddings from different models are never mixed — `book_chunks` rows carry an `embedding_model` stamp and `match_book_chunks` only retrieves vectors whose stamp matches the configured model. Switching embedding providers always requires re-running **Index for AI** on each book (the pipeline deletes a book's old chunks before inserting fresh ones, so re-indexing is idempotent). If you have chunks indexed with Gemini, clear them once: `update book_chunks set embedding = null;` then re-index — or rely on the `embedding_model` guard, which hides mismatched vectors from retrieval automatically.

Without the keys, everything except AI endpoints works; the UI shows a clear “not configured” state.

Without the key, everything except AI endpoints works; the UI shows a clear “not configured” state.

## 3. Vercel

1. Push the repository to GitHub.
2. On [vercel.com](https://vercel.com): **Add New → Project** → import the repo. Next.js is auto-detected; no build settings needed.
3. **Environment Variables** (Project → Settings → Environment Variables):

   | Key | Value | Environments |
   | --- | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | your Supabase project URL | Production, Preview, Development |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | anon key | all |
   | `SUPABASE_SERVICE_ROLE_KEY` | service-role key | all (server-only) |
   | `JINA_API_KEY` | Jina AI API key (embeddings) | all (server-only) |
   | `NVIDIA_API_KEY` | NVIDIA API key (`nvapi-…`, chat) | all (server-only) |
   | `NVIDIA_BASE_URL` | `https://integrate.api.nvidia.com/v1` (default) | all (server-only) |
   | `GOOGLE_BOOKS_API_KEY` | optional | all |
   | `NEXT_PUBLIC_APP_URL` | `https://<your-domain>` | Production |

4. **Deploy**. Then add your production URL to **Supabase → Authentication → URL Configuration**:
   - Site URL: `https://<your-domain>`
   - Redirect URLs: `https://<your-domain>/auth/callback`

> **Note on large books:** the AI ingestion route runs synchronously with `maxDuration = 300`. On Vercel's Hobby plan the cap is 60 s — use larger files on Pro, index big books locally with `npm run dev` (the chunks are stored in Supabase either way), or move ingestion to a Supabase Edge Function later.

## 4. GitHub Actions CI

`.github/workflows/ci.yml` runs on every push/PR:

- **build** — `npm ci` → `tsc --noEmit` → `next build` (with placeholder envs; no secrets needed).
- **smoke** — Playwright tests that need no backend (`--grep-invert @requires-backend`).
- **e2e** *(optional)* — full browser flows incl. upload/reader/AI. Enable by:
  1. Creating a **throwaway** Supabase project (apply the same migrations; disable email confirmation).
  2. Repository **variables**: `RUN_E2E = true`.
  3. Repository **secrets**: `E2E_SUPABASE_URL`, `E2E_SUPABASE_ANON_KEY`.
  4. For the AI pipeline test also add `E2E_API_KEY` (gates the test; the server itself needs `JINA_API_KEY` + `NVIDIA_API_KEY`; test tagged `@requires-openai`, skipped when absent).

## 5. Local development

```bash
npm install
cp .env.example .env.local        # fill in the values
npm run dev                       # http://localhost:3000
npm run typecheck                 # strict TS
npm test                          # unit tests (providers mocked, no keys needed)
npx playwright test --grep-invert @requires-backend
```

`npm install` also copies the PDF.js worker into `public/` (via `scripts/copy-pdf-worker.mjs`). If you ever see “worker” errors in the reader, run `node scripts/copy-pdf-worker.mjs`.

## 6. Optional demo content

Sign up in the running app, copy your user id (`select id from auth.users;` in the SQL editor), replace the UUID at the top of `supabase/seed.sql`, and run it. You get six public-domain classics with progress, sessions, collections, bookmarks and notes so the dashboard and statistics have real data. The seeded books are metadata-only — attach files by uploading, or import Gutenberg editions from Discover.

## 7. Hardening checklist

- [ ] SMTP configured for auth emails
- [ ] Email confirmation enabled for production
- [ ] Custom domain + HTTPS on Vercel
- [ ] Supabase ** backups** (paid tiers include PITR)
- [ ] Rotate `SUPABASE_SERVICE_ROLE_KEY` / `JINA_API_KEY` / `NVIDIA_API_KEY` if ever leaked (GitHub secret scanning + Vercel env history help)
- [ ] Review Supabase Auth rate limits / CAPTCHA for public deployments
