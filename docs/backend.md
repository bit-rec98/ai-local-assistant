# Backend

An Express 5 API written in strict TypeScript (`src/backend`). It has one job: let signed-in users chat with an
LLM, safely and within limits, and stream the answer back.

## API reference

### `GET /api/health`

Liveness check used by Render. No authentication.

```json
{ "status": "ok", "provider": "gemini", "model": "gemini-3.5-flash", "auth": "supabase" }
```

`auth` is `supabase` (configured), `not-configured` (chat will refuse requests), or `disabled` (local dev only).

### `POST /api/chat`

Streams an answer to a conversation.

**Headers:** `Content-Type: application/json`, `Authorization: Bearer <Supabase access token>`

**Body:**

```json
{
  "messages": [
    { "role": "user", "content": "What is a closure in JavaScript?" },
    { "role": "assistant", "content": "A closure is…" },
    { "role": "user", "content": "Show me an example." }
  ]
}
```

Rules: 1–40 messages; roles `user` or `assistant` only (the client cannot inject a `system` message); each
message ≤ 8,000 characters; whole conversation ≤ 32,000 characters; the last message must be from the user. Extra
fields are dropped. The server adds its own system prompt.

**Success:** `200 text/event-stream`, header `X-Quota-Remaining: <messages left today>`:

```
data: {"delta":"A closure"}

data: {"delta":" is a function"}

data: [DONE]
```

**Errors before streaming** are JSON `{ "error": "<message for the user>" }`:

| Status | When |
| --- | --- |
| 400 | Invalid body (see rules above) |
| 401 | Missing, invalid, expired, or anonymous token |
| 403 | Request from an origin not in `ALLOWED_ORIGINS` |
| 429 | Per-IP rate limit, the user's or the app's daily quota, or the provider's rate limit |
| 502 | Provider error |
| 503 | Model busy after retries and fallback, auth/quota service unavailable, or server not configured |

**Errors after streaming started** (rare) arrive as an SSE event, then the stream ends:

```
event: error
data: {"error":"The AI provider returned an error. Please try again."}
```

## Middleware pipeline

Order matters; each step can end the request.

| # | Step | Purpose |
| --- | --- | --- |
| 1 | Request log | One line per request: `[http] POST "/api/chat" 200 1834ms origin="https://…"` (successful health checks skipped) |
| 2 | Origin gate | Unknown browser origins get 403 and a `[cors] Blocked origin …` log line |
| 3 | `cors` | Adds CORS headers for allowed origins, exposes `X-Quota-Remaining`, caches preflights for 10 minutes |
| 4 | `express.json` | Parses bodies up to 100 kB |
| 5 | Rate limit (`/api/chat`) | 20 requests per minute per IP (`RATE_LIMIT_PER_MINUTE`) |
| 6 | `requireUser` | Verifies the Supabase token, see [Authentication](authentication.md) |
| 7 | Validation | Message rules above |
| 8 | Quota | Counts the request against daily limits; only valid requests are counted |
| 9 | LLM stream | Calls the provider and relays the stream |

The app sets `trust proxy` to one hop, so rate limiting uses the real client IP behind Render's proxy. A client that
disconnects mid-answer (or presses Stop) aborts the upstream LLM request, so the provider stops generating
tokens nobody will read. The message still counts toward the daily quota.

## LLM provider layer

`src/llm.ts` talks to any API that implements the OpenAI `chat/completions` streaming protocol. Gemini and Groq both
do, so switching providers is configuration, not code:

| `LLM_PROVIDER` | Base URL | Default model | Default fallback |
| --- | --- | --- | --- |
| `gemini` (default) | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.5-flash` | `gemini-3.5-flash-lite` |
| `groq` | `https://api.groq.com/openai/v1` | `openai/gpt-oss-120b` | `openai/gpt-oss-20b` |

`LLM_BASE_URL`, `LLM_MODEL`, and `LLM_FALLBACK_MODELS` override the presets.

### Retry and fallback

Free-tier models regularly answer `503 "high demand"` or run out of quota. `streamWithFallback` handles this
before the user sees an error:

```
for each model in [LLM_MODEL, ...LLM_FALLBACK_MODELS]:
    attempt 1 → on 500/502/503/504: wait 800 ms, attempt 2
              → on 429 (quota):   go straight to the next model
    on success: stream the answer and stop
    on 400/401/403 (e.g. bad key): fail immediately, no retry
```

Fallback only happens **before the first token is sent**, so a single answer never mixes two models. Each failure is
logged (`[llm] gemini-3.5-flash failed with 503 (attempt 1)`).

### Stream parsing

The provider's SSE stream is read with `fetch` and a `TextDecoder`, buffered line by line (chunks can split
lines), and only `choices[0].delta.content` is forwarded. The browser receives a smaller, provider-neutral format
(`{"delta": "..."}`), so the frontend does not depend on the provider.

## Configuration

All configuration comes from environment variables (`src/backend/.env` locally, Render dashboard in production).
The full table is in [Deployment → Configuration reference](deployment.md#configuration-reference).

On startup the server logs its effective configuration and warns about anything risky:

```
[startup] Auth: Supabase (https://<project-ref>.supabase.co); daily limits 50/user, 500 total
[startup] API listening on port 10000 (provider: gemini, model: gemini-3.5-flash)
[startup] Fallback models: gemini-3.5-flash-lite
[startup] Allowed origins: https://ai-webassistant.netlify.app
```

## Build and runtime

- **Development and tests** run the `.ts` sources directly with Node's built-in type stripping (Node ≥ 22.18), so
  there is no compile step or extra runner while iterating.
- **Production** compiles with `tsc` to `dist/` (`npm run build`), and `tsc` rewrites `.ts` import paths to `.js`.
  Render runs `npm ci && npm run build`, then `npm start`.
- `erasableSyntaxOnly` keeps the code compatible with type stripping (no enums or parameter properties).
