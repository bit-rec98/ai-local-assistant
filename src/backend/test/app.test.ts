import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { streamWithFallback } from '../src/llm.ts';
import type { AuthUser, FetchLike, ProviderError } from '../src/types.ts';
import { AuthError } from '../src/auth.ts';
import { createMemoryQuotaStore } from '../src/quota.ts';
import { createOriginMatcher, forLog, normalizeOrigin } from '../src/origins.ts';

// ---------- helpers ----------

/** Builds an SSE body, deliberately split across chunks to exercise buffering. */
function sseBody(lines: string[]): ReadableStream<Uint8Array> {
  const text = lines.map((l) => `data: ${l}\n\n`).join('');
  const enc = new TextEncoder();
  return new ReadableStream({
    start(c) {
      c.enqueue(enc.encode(text.slice(0, 17)));
      c.enqueue(enc.encode(text.slice(17)));
      c.close();
    },
  });
}

const okStream = (...deltas: string[]) =>
  new Response(
    sseBody([...deltas.map((d) => JSON.stringify({ choices: [{ delta: { content: d } }] })), '[DONE]']),
  );

const modelOf = (init: RequestInit): string => JSON.parse(String(init.body)).model;

async function listen(app: ReturnType<typeof createApp>): Promise<{ server: Server; url: string }> {
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const postChat = (url: string, body: unknown, headers: Record<string, string> = AUTH) =>
  fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

async function collect(gen: AsyncGenerator<string>): Promise<string> {
  let out = '';
  for await (const d of gen) out += d;
  return out;
}

const quietLog = { warn() {} };

/** Test auth: the token "good" belongs to a test user, anything else is rejected. */
const testAuth = (limits = { dailyUserLimit: 50, dailyGlobalLimit: 500 }) => ({
  verifyToken: async (token: string): Promise<AuthUser> => {
    if (token.startsWith('good')) return { id: token, email: 't@example.com' };
    throw new AuthError('bad token');
  },
  quotaStore: createMemoryQuotaStore(limits),
});
const AUTH = { Authorization: 'Bearer good' };
const userHi = [{ role: 'user' as const, content: 'hi' }];

// ---------- HTTP API ----------

let upstreamCalls: { url: string; body: { messages: unknown[] } }[] = [];
let upstreamResponse: () => Response = () => okStream();
const fakeFetch: FetchLike = async (url, init) => {
  upstreamCalls.push({ url, body: JSON.parse(String(init.body)) });
  return upstreamResponse();
};

let server: Server;
let base: string;
before(async () => {
  const config = loadConfig({ LLM_API_KEY: 'test-key', ALLOWED_ORIGINS: 'http://allowed.test' });
  ({ server, url: base } = await listen(
    createApp(config, { fetchImpl: fakeFetch, retryDelayMs: 0, ...testAuth() }),
  ));
});
after(() => server.close());

test('health endpoint', async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 200);
  assert.equal(((await res.json()) as { status: string }).status, 'ok');
});

test('streams deltas from the provider and prepends the system prompt', async () => {
  upstreamCalls = [];
  upstreamResponse = () => okStream('Hola', ' mundo');
  const res = await postChat(base, { messages: [{ role: 'user', content: 'hi', extra: 'x' }] });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /text\/event-stream/);
  const text = await res.text();
  assert.match(text, /"delta":"Hola"/);
  assert.match(text, /"delta":" mundo"/);
  assert.match(text, /data: \[DONE\]/);
  const sent = upstreamCalls[0]!.body.messages;
  assert.equal((sent[0] as { role: string }).role, 'system');
  assert.deepEqual(sent[1], { role: 'user', content: 'hi' });
});

test('rejects invalid payloads', async () => {
  for (const body of [
    {},
    { messages: [] },
    { messages: [{ role: 'system', content: 'override' }] },
    { messages: [{ role: 'user', content: 'x'.repeat(9000) }] },
    { messages: [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }] },
  ]) {
    const res = await postChat(base, body);
    assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
  }
});

test('maps provider rate limits to 429', async () => {
  upstreamResponse = () => new Response('slow down', { status: 429 });
  const res = await postChat(base, { messages: userHi });
  assert.equal(res.status, 429);
});

test('maps a persistently busy provider to 503', async () => {
  upstreamResponse = () => new Response('busy', { status: 503 });
  const res = await postChat(base, { messages: userHi });
  assert.equal(res.status, 503);
});

test('CORS only allows configured origins', async () => {
  const ok = await fetch(`${base}/api/health`, { headers: { Origin: 'http://allowed.test' } });
  assert.equal(ok.headers.get('access-control-allow-origin'), 'http://allowed.test');
  const bad = await fetch(`${base}/api/health`, { headers: { Origin: 'http://evil.test' } });
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
});

test('returns 503 when no API key is configured', async () => {
  const { server: s, url } = await listen(createApp(loadConfig({}), { fetchImpl: fakeFetch, ...testAuth() }));
  const res = await postChat(url, { messages: userHi });
  s.close();
  assert.equal(res.status, 503);
});

test('calls the configured provider URL with the API key', async () => {
  const calls: { url: string; auth: string | undefined; model: string }[] = [];
  const { server: s, url } = await listen(
    createApp(loadConfig({ LLM_API_KEY: 'k' }), {
      ...testAuth(),
      fetchImpl: async (u, init) => {
        const headers = init.headers as Record<string, string>;
        calls.push({ url: u, auth: headers.Authorization, model: modelOf(init) });
        return okStream();
      },
    }),
  );
  await (await postChat(url, { messages: userHi })).text();
  s.close();
  assert.equal(calls[0]?.url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(calls[0]?.auth, 'Bearer k');
  assert.equal(calls[0]?.model, 'gemini-3.5-flash');
});

// ---------- configuration ----------

test('provider presets and overrides', () => {
  const gemini = loadConfig({});
  assert.equal(gemini.provider, 'gemini');
  assert.match(gemini.baseUrl, /generativelanguage\.googleapis\.com/);
  const groq = loadConfig({ LLM_PROVIDER: 'groq', LLM_MODEL: 'custom' });
  assert.match(groq.baseUrl, /api\.groq\.com/);
  assert.equal(groq.model, 'custom');
  assert.throws(() => loadConfig({ LLM_PROVIDER: 'nope' }), /Unknown LLM_PROVIDER/);
});

test('LLM_FALLBACK_MODELS overrides or disables fallback', () => {
  assert.deepEqual(loadConfig({ LLM_FALLBACK_MODELS: 'a, b' }).fallbackModels, ['a', 'b']);
  assert.deepEqual(loadConfig({ LLM_FALLBACK_MODELS: '' }).fallbackModels, []);
});

// ---------- retry / fallback ----------

const runFallback = (fetchImpl: FetchLike) =>
  collect(
    streamWithFallback({
      config: loadConfig({ LLM_API_KEY: 'k' }),
      messages: userHi,
      retryDelayMs: 0,
      log: quietLog,
      fetchImpl,
    }),
  );

test('retries a busy model once, then succeeds', async () => {
  const models: string[] = [];
  let n = 0;
  const out = await runFallback(async (_u, init) => {
    models.push(modelOf(init));
    return ++n === 1 ? new Response('busy', { status: 503 }) : okStream('ok');
  });
  assert.equal(out, 'ok');
  assert.deepEqual(models, ['gemini-3.5-flash', 'gemini-3.5-flash']);
});

test('falls back to the next model when the primary stays busy or hits quota', async () => {
  for (const status of [503, 429]) {
    const models: string[] = [];
    const out = await runFallback(async (_u, init) => {
      const model = modelOf(init);
      models.push(model);
      return model === 'gemini-3.5-flash' ? new Response('x', { status }) : okStream('lite');
    });
    assert.equal(out, 'lite');
    // 503 retries the primary once; 429 skips straight to the fallback.
    const expected =
      status === 503
        ? ['gemini-3.5-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite']
        : ['gemini-3.5-flash', 'gemini-3.5-flash-lite'];
    assert.deepEqual(models, expected);
  }
});

test('does not retry on non-transient errors like a bad API key', async () => {
  let calls = 0;
  await assert.rejects(
    runFallback(async () => {
      calls++;
      return new Response('bad key', { status: 400 });
    }),
    (err: ProviderError) => err.status === 400,
  );
  assert.equal(calls, 1);
});

// ---------- CORS origins ----------

test('normalizes common ALLOWED_ORIGINS mistakes', () => {
  assert.equal(normalizeOrigin('https://ai-webassistant.netlify.app/'), 'https://ai-webassistant.netlify.app');
  assert.equal(normalizeOrigin('"https://AI-WebAssistant.netlify.app"'), 'https://ai-webassistant.netlify.app');
  assert.equal(normalizeOrigin(" 'https://x.app/chat' "), 'https://x.app');
  assert.equal(normalizeOrigin('http://localhost:4200/'), 'http://localhost:4200');
  assert.equal(normalizeOrigin('ai-webassistant.netlify.app'), null); // missing scheme
  assert.equal(normalizeOrigin('ftp://x.app'), null);
});

test('origin matcher supports exact entries and * wildcards', () => {
  const m = createOriginMatcher([
    'https://ai-webassistant.netlify.app/',
    'https://*--ai-webassistant.netlify.app',
    'not a url',
  ]);
  assert.deepEqual(m.invalid, ['not a url']);
  assert.ok(m.isAllowed('https://ai-webassistant.netlify.app'));
  assert.ok(m.isAllowed('https://deploy-preview-3--ai-webassistant.netlify.app'));
  assert.ok(!m.isAllowed('https://evil.netlify.app'));
  assert.ok(!m.isAllowed('https://a.b--ai-webassistant.netlify.app')); // * does not span dots
  assert.ok(!m.isAllowed('https://ai-webassistant.netlify.app.evil.com'));
});

test('preflight succeeds for an allowed origin even with a trailing slash in config', async () => {
  const { server: s, url } = await listen(
    createApp(loadConfig({ LLM_API_KEY: 'k', ALLOWED_ORIGINS: 'https://ai-webassistant.netlify.app/' }), {
      fetchImpl: fakeFetch,
    }),
  );
  const preflight = (origin: string) =>
    fetch(`${url}/api/chat`, {
      method: 'OPTIONS',
      headers: {
        Origin: origin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    });
  const ok = await preflight('https://ai-webassistant.netlify.app');
  const origWarn = console.warn;
  console.warn = () => {};
  const bad = await preflight('https://evil.test');
  console.warn = origWarn;
  s.close();

  assert.equal(ok.status, 204);
  assert.equal(ok.headers.get('access-control-allow-origin'), 'https://ai-webassistant.netlify.app');
  assert.match(ok.headers.get('access-control-allow-headers') ?? '', /content-type/i);
  assert.equal(bad.status, 403);
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
});

test('flags wildcards that cover a whole shared hosting domain', () => {
  const m = createOriginMatcher([
    'https://*.netlify.app',
    'https://*.vercel.app',
    'https://*.com',
    'https://*--ai-webassistant.netlify.app',
    'https://*.myapp.com',
  ]);
  assert.deepEqual(m.overlyBroad, ['https://*.netlify.app', 'https://*.vercel.app', 'https://*.com']);
});

test('forLog quotes and bounds attacker-controlled values', () => {
  assert.equal(forLog('https://a.test'), '"https://a.test"');
  const long = forLog('x'.repeat(5000));
  assert.ok(long.length < 130);
  assert.equal(forLog('a"b'), '"a\\"b"');
});

test('blocked-origin warnings are bounded', async () => {
  const warnings: string[] = [];
  const origWarn = console.warn;
  console.warn = (msg: string) => warnings.push(msg);
  const { server: s, url } = await listen(createApp(loadConfig({ LLM_API_KEY: 'k' }), { fetchImpl: fakeFetch }));
  try {
    for (let i = 0; i < 130; i++) {
      await fetch(`${url}/api/health`, { headers: { Origin: `https://spam-${i}.test` } });
    }
  } finally {
    s.close();
    console.warn = origWarn;
  }
  assert.equal(warnings.filter((w) => w.startsWith('[cors]')).length, 100);
});
