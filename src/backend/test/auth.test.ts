import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { SignJWT, exportJWK, generateKeyPair, type JWK } from 'jose';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { bearerToken, createSupabaseVerifier, AuthError } from '../src/auth.ts';
import { createMemoryQuotaStore, createSupabaseQuotaStore } from '../src/quota.ts';
import type { FetchLike } from '../src/types.ts';

// A local stand-in for a Supabase project that publishes its public signing keys (JWKS).
let jwksServer: Server;
let supabaseUrl: string;
let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;

before(async () => {
  const pair = await generateKeyPair('ES256');
  privateKey = pair.privateKey;
  otherPrivateKey = (await generateKeyPair('ES256')).privateKey;
  const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: 'test-key', alg: 'ES256', use: 'sig' };

  jwksServer = createServer((req, res) => {
    if (req.url === '/auth/v1/.well-known/jwks.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ keys: [jwk] }));
    } else {
      res.writeHead(404).end();
    }
  });
  jwksServer.listen(0);
  await new Promise<void>((r) => jwksServer.once('listening', () => r()));
  supabaseUrl = `http://127.0.0.1:${(jwksServer.address() as AddressInfo).port}`;
});
after(() => jwksServer.close());

function token(
  claims: Record<string, unknown> = {},
  { key = privateKey, issuer = `${supabaseUrl}/auth/v1`, expiresIn = '1h' } = {},
) {
  return new SignJWT({ role: 'authenticated', email: 'a@example.com', ...claims })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key' })
    .setSubject('11111111-1111-1111-1111-111111111111')
    .setIssuer(issuer)
    .setAudience('authenticated')
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key);
}

const authConfig = () => ({
  disabled: false,
  supabaseUrl,
  supabaseSecretKey: 'sb_secret_test',
  dailyUserLimit: 50,
  dailyGlobalLimit: 500,
});

// ---------- token verification ----------

test('bearerToken parses the Authorization header', () => {
  assert.equal(bearerToken('Bearer abc.def'), 'abc.def');
  assert.equal(bearerToken('bearer abc'), 'abc');
  assert.equal(bearerToken('Basic abc'), null);
  assert.equal(bearerToken(undefined), null);
});

test('accepts a valid Supabase token signed with the project key', async () => {
  const verify = createSupabaseVerifier(authConfig());
  const user = await verify(await token());
  assert.equal(user.id, '11111111-1111-1111-1111-111111111111');
  assert.equal(user.email, 'a@example.com');
});

test('rejects forged, expired, foreign, anonymous and non-user tokens', async () => {
  const verify = createSupabaseVerifier(authConfig());
  const cases: [string, Promise<string>][] = [
    ['signed with another key', token({}, { key: otherPrivateKey })],
    ['expired', token({}, { expiresIn: '-1m' })],
    ['other project', token({}, { issuer: 'https://other.supabase.co/auth/v1' })],
    ['anonymous user', token({ is_anonymous: true })],
    ['anon role', token({ role: 'anon' })],
  ];
  for (const [name, t] of cases) {
    await assert.rejects(verify(await t), AuthError, name);
  }
  await assert.rejects(verify('not-a-jwt'), AuthError);
  // alg "none" must never be accepted.
  const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":"x","role":"authenticated"}').toString('base64url')}.`;
  await assert.rejects(verify(unsigned), AuthError);
});

test('legacy HS256 tokens are checked with the Supabase Auth server', async () => {
  // decodeProtectedHeader only reads the header, so a token whose header says HS256 is enough here.
  const hsHeader = Buffer.from('{"alg":"HS256"}').toString('base64url');
  const valid = `${hsHeader}.e30.valid`;
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const headers = init.headers as Record<string, string>;
    calls.push({ url, headers });
    return headers.Authorization === `Bearer ${valid}`
      ? Response.json({ id: 'u-1', email: 'b@example.com' })
      : new Response('{}', { status: 401 });
  };
  const verify = createSupabaseVerifier(authConfig(), fetchImpl);

  assert.equal((await verify(valid)).id, 'u-1');
  assert.equal(calls[0]?.url, `${supabaseUrl}/auth/v1/user`);
  assert.equal(calls[0]?.headers.apikey, 'sb_secret_test');
  await assert.rejects(verify(`${hsHeader}.e30.forged`), AuthError);
});

// ---------- quotas ----------

test('memory quota enforces per-user and global daily limits', async () => {
  const q = createMemoryQuotaStore({ dailyUserLimit: 2, dailyGlobalLimit: 3 });
  assert.deepEqual(await q.consume('a'), { allowed: true, remaining: 1 });
  assert.deepEqual(await q.consume('a'), { allowed: true, remaining: 0 });
  assert.deepEqual(await q.consume('a'), { allowed: false, reason: 'user' });
  assert.deepEqual(await q.consume('b'), { allowed: true, remaining: 1 });
  assert.deepEqual(await q.consume('c'), { allowed: false, reason: 'global' });
});

test('Supabase quota store calls the RPC with the right key headers', async () => {
  const seen: { url: string; headers: Record<string, string>; body: unknown }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    seen.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return Response.json({ allowed: true, remaining: 7 });
  };

  const result = await createSupabaseQuotaStore(authConfig(), fetchImpl).consume('u-1');
  assert.deepEqual(result, { allowed: true, remaining: 7 });
  assert.equal(seen[0]?.url, `${supabaseUrl}/rest/v1/rpc/consume_chat_quota`);
  assert.equal(seen[0]?.headers.apikey, 'sb_secret_test');
  assert.equal(seen[0]?.headers.Authorization, undefined, 'new secret keys must not be sent as Bearer');
  assert.deepEqual(seen[0]?.body, { p_user_id: 'u-1', p_user_limit: 50, p_global_limit: 500 });

  await createSupabaseQuotaStore({ ...authConfig(), supabaseSecretKey: 'eyJlegacy' }, fetchImpl).consume('u-1');
  assert.equal(seen[1]?.headers.Authorization, 'Bearer eyJlegacy');
});

// ---------- /api/chat end to end ----------

const okLlm: FetchLike = async () =>
  new Response('data: {"choices":[{"delta":{"content":"hi"}}]}\n\ndata: [DONE]\n\n');

/** memoryQuota: use in-memory quotas (from the config's limits) instead of calling Supabase. */
async function startApp(env: Record<string, string>, { memoryQuota = false } = {}) {
  const config = loadConfig({ LLM_API_KEY: 'k', ...env });
  const app = createApp(config, {
    fetchImpl: okLlm,
    quotaStore: memoryQuota ? createMemoryQuotaStore(config.auth) : undefined,
  });
  const server = app.listen(0);
  await new Promise<void>((r) => server.once('listening', () => r()));
  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

const chat = (url: string, headers: Record<string, string> = {}) =>
  fetch(`${url}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }),
  });

test('chat requires a valid token and enforces the daily quota', async () => {
  const { server, url } = await startApp(
    { SUPABASE_URL: supabaseUrl, SUPABASE_SECRET_KEY: 'sb_secret_test', DAILY_USER_LIMIT: '1' },
    { memoryQuota: true },
  );
  try {
    assert.equal((await chat(url)).status, 401, 'no token');
    assert.equal((await chat(url, { Authorization: 'Bearer junk' })).status, 401, 'junk token');
    assert.equal(
      (await chat(url, { Authorization: `Bearer ${await token({}, { key: otherPrivateKey })}` })).status,
      401,
      'forged token',
    );

    const auth = { Authorization: `Bearer ${await token()}` };
    const ok = await chat(url, auth);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('x-quota-remaining'), '0');
    await ok.text();

    const limited = await chat(url, auth);
    assert.equal(limited.status, 429);
    assert.match(((await limited.json()) as { error: string }).error, /today's limit of 1/);
  } finally {
    server.close();
  }
});

test('chat fails closed when auth is not configured', async () => {
  const { server, url } = await startApp({});
  try {
    const res = await chat(url, { Authorization: `Bearer ${await token()}` });
    assert.equal(res.status, 503);
    const health = (await (await fetch(`${url}/api/health`)).json()) as { auth: string };
    assert.equal(health.auth, 'not-configured');
  } finally {
    server.close();
  }
});

test('AUTH_DISABLED=true opens the chat for local development', async () => {
  const { server, url } = await startApp({ AUTH_DISABLED: 'true' });
  try {
    const res = await chat(url);
    assert.equal(res.status, 200);
    await res.text();
  } finally {
    server.close();
  }
});

// ---------- configuration diagnostics ----------

test('authConfigIssues names missing or wrong settings without echoing values', async () => {
  const { authConfigIssues } = await import('../src/config.ts');
  const issues = (env: Record<string, string>) => authConfigIssues(loadConfig(env).auth);

  assert.deepEqual(issues({}), ['SUPABASE_URL is not set', 'SUPABASE_SECRET_KEY is not set']);
  assert.deepEqual(issues({ SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x' }), []);
  // Supabase docs call the legacy key SUPABASE_SERVICE_ROLE_KEY; accept that name too.
  assert.deepEqual(issues({ SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_x' }), []);
  assert.match(
    issues({ SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SECRET_KEY: 'sb_publishable_x' })[0] ?? '',
    /publishable key/,
  );
  const anonJwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from('{"role":"anon"}').toString('base64url')}.sig`;
  assert.match(issues({ SUPABASE_URL: 'https://abc.supabase.co', SUPABASE_SECRET_KEY: anonJwt })[0] ?? '', /anon key/);
  assert.match(
    issues({ SUPABASE_URL: 'https://abc.supabase.co/rest/v1', SUPABASE_SECRET_KEY: 'sb_secret_x' })[0] ?? '',
    /no path/,
  );
  assert.deepEqual(issues({ AUTH_DISABLED: 'true' }), []);
});

test('health reports which auth settings are missing', async () => {
  const { server, url } = await startApp({ SUPABASE_URL: 'https://abc.supabase.co' });
  try {
    const health = (await (await fetch(`${url}/api/health`)).json()) as { auth: string; authIssues?: string[] };
    assert.equal(health.auth, 'not-configured');
    assert.deepEqual(health.authIssues, ['SUPABASE_SECRET_KEY is not set']);
  } finally {
    server.close();
  }
});
