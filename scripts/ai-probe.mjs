#!/usr/bin/env node
/**
 * BookVault AI provider probe — verifies both providers in one shot, without
 * starting the app:
 *   • Jina AI (embeddings): jina-embeddings-v5-text-nano via /v1/embeddings
 *   • NVIDIA (chat): OpenAI-compatible /models + /chat/completions
 *
 * Usage:  npm run ai:probe
 * Reads .env.local on top of the real environment (existing env vars win).
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function loadEnvLocal() {
  const path = join(here, '..', '.env.local');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const value = match[2].replace(/^["']|["']$/g, '').trim();
    if (value !== '' && process.env[match[1]] === undefined) process.env[match[1]] = value;
  }
}
loadEnvLocal();

// Configuration — mirrors src/lib/ai/jina.ts and src/lib/ai/openai.ts.
const jinaKey = process.env.JINA_API_KEY || '';
const jinaModel = process.env.JINA_EMBEDDING_MODEL || 'jina-embeddings-v5-text-nano';
const jinaDims = Number(process.env.JINA_EMBEDDING_DIMENSIONS) || 768;
const JINA_BASE = 'https://api.jina.ai/v1';

const nvidiaKey =
  process.env.NVIDIA_API_KEY || process.env.API_KEY || process.env.OPENAI_API_KEY || '';
const nvidiaBaseUrl = (
  process.env.NVIDIA_BASE_URL || process.env.OPENAI_BASE_URL || 'https://integrate.api.nvidia.com/v1'
).replace(/\/+$/, '');
const chatModel = process.env.OPENAI_CHAT_MODEL || 'nvidia/nemotron-3.5-lightning-30b-a3b';

const results = [];
function record(name, ok, detail) {
  results.push(ok);
  console.log(`${ok ? '\u2714' : '\u2718'} ${name}`);
  if (detail) console.log(`    ${String(detail).replace(/\n/g, '\n    ')}`);
}

async function post(url, headers, body) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // non-JSON body (e.g. NVIDIA gateway's plain-text "404 page not found")
  }
  return { status: response.status, ok: response.ok, data, text };
}

async function get(url, headers) {
  const response = await fetch(url, { headers: { Accept: 'application/json', ...headers } });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // see above
  }
  return { status: response.status, ok: response.ok, data, text };
}

console.log('BookVault AI probe (embeddings: Jina · chat: NVIDIA)');
console.log(`  jina model    ${jinaModel} @ ${jinaDims}d — key ${jinaKey ? `${jinaKey.slice(0, 6)}…` : 'MISSING'}`);
console.log(`  nvidia chat   ${chatModel} @ ${nvidiaBaseUrl} — key ${nvidiaKey ? `${nvidiaKey.slice(0, 8)}…` : 'MISSING'}`);
console.log('');

if (!jinaKey) {
  record('JINA_API_KEY configured', false, 'Create a key at jina.ai → API Keys and set JINA_API_KEY in .env.local.');
}
if (!nvidiaKey) {
  record('NVIDIA_API_KEY configured', false, 'Create a key at build.nvidia.com and set NVIDIA_API_KEY in .env.local.');
}
if (!jinaKey || !nvidiaKey) process.exit(1);

// 1. Jina embeddings — the exact call shape the RAG pipeline uses.
const embed = await post(
  `${JINA_BASE}/embeddings`,
  { Authorization: `Bearer ${jinaKey}` },
  {
    model: jinaModel,
    task: 'retrieval.query',
    dimensions: jinaDims,
    input: ['The quick brown fox jumps over the lazy dog.'],
  }
);
if (embed.ok && Array.isArray(embed.data?.data) && Array.isArray(embed.data.data[0]?.embedding)) {
  const dims = embed.data.data[0].embedding.length;
  record(`POST jina /v1/embeddings (${jinaModel})`, true, `Returned a ${dims}-dimensional vector.`);
  record(
    '  dimension matches JINA_EMBEDDING_DIMENSIONS and vector(768)',
    dims === jinaDims && dims === 768,
    dims === 768
      ? 'ok'
      : `Got ${dims}. jina-embeddings-v5-text-nano supports Matryoshka sizes 32…768 — after changing JINA_EMBEDDING_DIMENSIONS you MUST also alter the vector(768) column and re-index.`
  );
} else {
  record(
    `POST jina /v1/embeddings (${jinaModel})`,
    false,
    `HTTP ${embed.status}: ${(embed.data ? JSON.stringify(embed.data) : embed.text).slice(0, 200)}`
  );
}

// 2. NVIDIA model listing — best effort; the gateway may not expose it.
const listing = await get(`${nvidiaBaseUrl}/models`, { Authorization: `Bearer ${nvidiaKey}` });
if (listing.ok && Array.isArray(listing.data?.data)) {
  const ids = listing.data.data.map((m) => m.id);
  record('GET nvidia /models', true, `${ids.length} models visible to this key.`);
  const found = ids.some((id) => id === chatModel);
  record(
    '  chat model listed',
    found,
    found ? chatModel : `"${chatModel}" is NOT in the list — use one of the listed IDs or pick from build.nvidia.com/models.`
  );
} else {
  record(
    'GET nvidia /models',
    listing.status === 404,
    listing.status === 404
      ? 'This endpoint does not expose model listing (normal) — continuing with a direct chat call.'
      : `HTTP ${listing.status}: ${listing.text.slice(0, 160)}`
  );
}

// 3. NVIDIA chat — reasoning disabled + realistic budget, exactly like the app.
function stripThinking(text) {
  return String(text ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

async function probeChat(label, messages, maxTokens) {
  const body = {
    model: chatModel,
    messages,
    max_tokens: maxTokens,
    temperature: 0.3,
    // NVIDIA NIM extension sent verbatim in the HTTP body (reasoning off).
    chat_template_kwargs: { enable_thinking: false },
  };
  const chat = await post(`${nvidiaBaseUrl}/chat/completions`, { Authorization: `Bearer ${nvidiaKey}` }, body);
  const choice = chat.data?.choices?.[0];
  const content = stripThinking(choice?.message?.content);
  const finish = choice?.finish_reason ?? null;
  const usage = chat.data?.usage ?? null;
  record(
    `${label} — non-empty answer`,
    chat.ok && content.length > 0,
    content
      ? `Replied (${content.length} chars, finish_reason=${finish}, usage=${JSON.stringify(usage)}): "${content.slice(0, 80)}…"`
      : chat.ok
        ? `EMPTY ANSWER — finish_reason=${finish}, usage=${JSON.stringify(usage)}. If finish_reason=length, the model spent the budget thinking: keep chat_template_kwargs.enable_thinking=false and raise max_tokens.`
        : `HTTP ${chat.status}: ${(chat.data ? JSON.stringify(chat.data) : chat.text).slice(0, 200)}`
  );
  record(`${label} — finish_reason valid`, chat.ok && ['stop', 'length'].includes(finish), `finish_reason=${finish}`);
  record(`${label} — token usage captured`, chat.ok && Number(usage?.total_tokens) > 0, usage ? `${usage.total_tokens} tokens` : 'missing');
  return chat.ok && content.length > 0 && ['stop', 'length'].includes(finish);
}

console.log('    request config: chat_template_kwargs={ enable_thinking: false } · max_tokens=4096 (reasoning off, like the app)');

const bookContext =
  '[1] (Deep Work — p. 96) Attention is a muscle: schedules that protect focused blocks beat willpower. Shallow work fills the space left by undefined priorities.';
const suite = [
  ['General conversation', [{ role: 'user', content: 'Hi, how are you? Reply in one short sentence.' }], 4096],
  [
    'Book question (RAG-shaped)',
    [
      { role: 'system', content: 'Answer strictly from the numbered context passages. Cite like [1].' },
      { role: 'user', content: `Context passages retrieved from my library:\n\n${bookContext}\n\nQuestion: What does the author say about attention?` },
    ],
    2048,
  ],
  [
    'Summarization',
    [{ role: 'user', content: 'Summarize the main ideas of Deep Work by Cal Newport in about 500 words.' }],
    4096,
  ],
];

let suiteOk = true;
for (const [label, messages, maxTokens] of suite) {
  suiteOk = (await probeChat(label, messages, maxTokens)) && suiteOk;
}

const passed = results.filter(Boolean).length;
console.log(`\n${passed}/${results.length} checks passed.`);
process.exit(results.every(Boolean) && suiteOk ? 0 : 1);
