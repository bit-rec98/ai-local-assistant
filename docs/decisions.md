# Decision log

Short records of the main technical decisions, in the order they were made. Each lists the context, the decision, and
the trade-offs accepted.

## 1. A hosted LLM instead of a local model

**Context:** the project started as a "local assistant" idea (an LLM running on the developer's machine through
Ollama). A deployed demo cannot reach a model on someone's laptop, and serving a model in the cloud is not free.

**Decision:** call a hosted LLM API with a free tier from the backend.

**Trade-offs:** depends on a third party's free-tier limits and terms; in exchange it costs nothing and needs no GPU.

## 2. OpenAI-compatible protocol as the provider abstraction

**Context:** free tiers change often (models get retired, quotas shift), so the provider might need to change.

**Decision:** implement one streaming client for the OpenAI `chat/completions` protocol, which Gemini, Groq,
OpenRouter and Ollama all expose. Providers are presets of base URL + default models.

**Trade-offs:** provider-specific features (Gemini's native multimodal API, for example) are out of reach; switching
providers is a configuration change.

## 3. Google Gemini as the default provider (Groq kept as an option)

**Context:** Groq was the first choice (fast, free, OpenAI-compatible), but its console could not be accessed during
setup. Gemini's API key comes from Google AI Studio with an existing Google account.

**Decision:** default to Gemini (`gemini-3.5-flash`, fallback `gemini-3.5-flash-lite`), keep Groq as a preset.

**Trade-offs:** on the free tier Google may use prompts to improve its products (documented for users).
Preview models were frequently overloaded (503), which led to decision 4. Stable models are the default.

## 4. Retry once, then fall back to another model

**Context:** free-tier models return 503 "high demand" and 429 "quota exceeded" in normal operation.

**Decision:** retry transient errors once after 800 ms, skip immediately to the next model on 429, never retry
client errors, and never switch models after text has been sent.

**Trade-offs:** a slightly slower first token in bad moments, in exchange for far fewer user-visible errors.

## 5. Server-Sent Events over a plain POST response

**Context:** LLM answers take seconds; showing text as it is generated is expected UX.

**Decision:** the API responds to `POST /api/chat` with `text/event-stream`, and the browser reads it with
`fetch` + `ReadableStream` (not `EventSource`, which only supports GET and cannot send an `Authorization` header).

**Trade-offs:** WebSockets would add connection management for no benefit, since traffic is one request and one
streamed answer. SSE works through proxies and needs no extra server infrastructure.

## 6. Express backend in TypeScript, run with Node type stripping

**Context:** the frontend is TypeScript; a single language reduces context switching. Build tooling should stay
minimal.

**Decision:** strict TypeScript; dev and tests run `.ts` files directly on Node ≥ 22.18; production compiles with
`tsc` (`rewriteRelativeImportExtensions`), so Render runs plain JavaScript.

**Trade-offs:** requires a recent Node and forbids non-erasable syntax (enums, parameter properties); in exchange
there is no `ts-node`/`tsx` dependency and no build step while iterating.

## 7. Split hosting: Netlify (static) + Render (API)

**Context:** free hosting with Git-based deploys; the frontend is static, while the API needs a long-running process
for streaming.

**Decision:** Netlify serves the Angular build; Render runs the Express service. The API URL and Supabase settings
are injected at frontend build time.

**Trade-offs:** cross-origin requests require CORS configuration (see decision 8); Render's free instance sleeps
when idle (cold starts of 30–60 s).

## 8. Strict, forgiving, loud CORS

**Context:** the first deploy failed with an opaque CORS error. `ALLOWED_ORIGINS` contained a trailing slash, the
`cors` package silently skipped the request, and the preflight fell through to a 404 with nothing in the logs.

**Decision:** normalize configured origins (quotes, slashes, paths, case), reject unknown origins with an explicit
403 and a log line, support scoped wildcards for deploy previews, warn about over-broad wildcards, and log every
request.

**Trade-offs:** slightly more code than `cors({ origin: [...] })`; misconfigurations now show their cause in
the logs instead of failing silently.

## 9. Supabase Auth instead of custom authentication

**Context:** the API needed protection from spam. Building auth in-house means password hashing, email verification,
password reset, an email sender, OAuth, and a database to maintain, all of it security-sensitive code.

**Decision:** Supabase Auth (email + password with confirmation, Google OAuth). The API only verifies JWTs, locally
against the project's JWKS with `jose`.

**Alternatives:** custom auth on Express + Postgres (more control, much more risk and code); Firebase Auth (good
Google sign-in, but no relational DB for quotas).

**Trade-offs:** dependency on Supabase; in exchange account management is handled, and a free Postgres comes
included.

## 10. Daily quotas in Postgres, enforced atomically

**Context:** sign-in alone does not stop one account from draining the LLM quota. The API's memory is not durable
(free instances restart on wake).

**Decision:** a PL/pgSQL function increments per-user and global counters with conditional upserts in one
transaction. It is callable only with the service role. The table is locked by RLS.

**Trade-offs:** one extra round trip to Supabase per message; requests are counted even if the LLM then fails.

## 11. Fail closed

**Context:** a missing environment variable should never silently turn auth off in production.

**Decision:** without Supabase settings the chat answers 503. Disabling auth requires an explicit
`AUTH_DISABLED=true`, which is logged as a warning and visible in `/api/health`.

## 12. Public schema, public design

**Context:** the quota schema and auth design are visible in a public repository.

**Decision:** keep them public. Security rests on signatures, RLS and grants, not on hiding the implementation.
Rewriting Git history would not have removed them from GitHub's PR records anyway.
