# AI Assistant

A web-based chat assistant. The user types in an Angular single-page app, the message goes to a small
Node.js/Express API, and the API streams the answer back from a hosted large language model, token by token.

The default LLM is **Google Gemini** through its free tier (`gemini-3.5-flash`, with `gemini-3.5-flash-lite` as
a fallback). Because the backend speaks the OpenAI-compatible chat-completions protocol, it can switch to
**Groq** or any other compatible provider with environment variables only.

## Features

- **Streaming chat**: answers appear as they are generated (Server-Sent Events), with Stop and New chat controls.
- **Resilient to provider hiccups**: a busy model (503) is retried once, and a busy or out-of-quota model (429)
  falls back to the next configured model before anything is shown to the user.
- **Provider-agnostic backend**: Gemini by default, Groq built in, any OpenAI-compatible API via `LLM_BASE_URL`.
- **Secrets stay server-side**: the API key lives only on the backend; the browser never sees it.
- **Sign-in required**: accounts via Supabase Auth, with email + password (confirmed by email) or Google.
  The API verifies every request's access token and rejects anonymous calls.
- **Spam protection**: per-user and app-wide daily message limits stored in Postgres, plus per-IP rate limiting,
  a CORS allow-list, and size limits on conversations.
- **Free to host**: designed for Render (API) plus Vercel or Netlify (frontend) free tiers.

## Architecture

```
┌────────────────────────┐   POST /api/chat    ┌──────────────────────┐   chat/completions   ┌─────────────────┐
│ Angular 18 SPA         │ ──────────────────▶ │ Express 5 API        │ ───────────────────▶ │ Gemini (default)│
│ Vercel / Netlify       │ ◀── SSE stream ──── │ Render               │ ◀── SSE stream ───── │ or Groq         │
└───────────┬────────────┘   + Bearer token    └──────────┬───────────┘                      └─────────────────┘
            │ sign-up / sign-in                           │ verify token (JWKS), count daily quota
            ▼                                             ▼
┌──────────────────────────────────────────────────────────────────────┐
│ Supabase: Auth (email + password, Google) and Postgres (quotas)        │
└──────────────────────────────────────────────────────────────────────┘
```

1. The user signs in through Supabase Auth in the browser; supabase-js keeps the session and refreshes it.
2. The chat page sends the conversation (`{ messages: [{ role, content }] }`) to `POST /api/chat` with
   `Authorization: Bearer <access token>`.
3. The API verifies the token's signature against the Supabase project's public keys, validates the request, and
   counts it against the user's and the app's daily limits (`consume_chat_quota` in Postgres). The remaining
   messages for today come back in the `X-Quota-Remaining` header.
4. The API adds the system prompt and calls the provider with `stream: true`.
5. Each text chunk is forwarded to the browser as an SSE event `data: {"delta": "..."}`, ending with `data: [DONE]`.
   Errors before streaming starts return JSON with a 4xx/5xx status; errors mid-stream arrive as `event: error`.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Angular 18 (standalone components, signals), TypeScript, SCSS |
| Backend | Node.js ≥ 22.18, Express 5, TypeScript (compiled with `tsc`; run directly in dev via Node type stripping) |
| LLM | Google Gemini API (OpenAI-compatible endpoint); Groq as an alternative |
| Auth & data | Supabase Auth (supabase-js in the browser, `jose` JWT verification in the API), Supabase Postgres |
| Tests | `node:test` (backend), Jasmine + Karma (frontend) |
| Hosting | Render (backend), Vercel or Netlify (frontend) |

## Project structure

```
.
├── src/
│   ├── backend/                  Express API (TypeScript)
│   │   ├── src/
│   │   │   ├── server.ts         Entry point: loads config, starts HTTP server
│   │   │   ├── app.ts            Routes, CORS, auth check, quotas, SSE streaming
│   │   │   ├── auth.ts           Supabase access-token verification
│   │   │   ├── quota.ts          Daily quotas (Supabase RPC; in-memory for local dev)
│   │   │   ├── origins.ts        CORS origin normalization and matching
│   │   │   ├── llm.ts            Provider client, retry and model fallback
│   │   │   ├── config.ts         Environment variables and provider presets
│   │   │   ├── validation.ts     Request validation and limits
│   │   │   ├── types.ts          Shared types
│   │   │   └── list-models.ts    `npm run models`: lists models your key can use
│   │   ├── test/                 API, auth, quota, config and fallback tests
│   │   └── .env.example
│   └── frontend/                 Angular app
│       ├── src/app/
│       │   ├── pages/            Chat, login, register, reset-password, home
│       │   ├── core/services/    AuthService + route guards, ChatService (streaming client)
│       │   └── layout/           Header and footer
│       ├── scripts/set-env.ts    Generates the environment file from API_URL / SUPABASE_* variables
│       └── vercel.json
├── supabase/migrations/          SQL for the daily quota table and function
├── render.yaml                   Render blueprint for the backend
└── netlify.toml                  Netlify config for the frontend
```

## Getting started

Requirements: Node.js 22.18 or newer, a free Gemini API key from https://aistudio.google.com/apikey, and a free
Supabase project (see [Supabase setup](#supabase-setup)).

```bash
# Backend: http://localhost:3000
cd src/backend
cp .env.example .env          # set LLM_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY
npm install
npm run models                # optional: check which models your key can use
npm run dev

# Frontend: http://localhost:4200 (in a second terminal)
cd src/frontend
cp .env.example .env          # set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY
npm install
npm start
```

Open http://localhost:4200, create an account (or use Google), and start chatting.

To work on the chat without Supabase, set `AUTH_DISABLED=true` in the backend `.env` (never in production): the
API then skips the token check and uses in-memory quotas. The frontend still needs Supabase to show the chat page.

### Supabase setup

1. Create a free project at https://supabase.com.
2. **Quota table:** SQL Editor → New query → paste `supabase/migrations/20261207000000_daily_chat_quota.sql` → Run.
3. **Keys:** Project Settings → API Keys. The **publishable** key goes to the frontend; the **secret** key goes to
   the backend only.
4. **URLs:** Authentication → URL Configuration:
   - Site URL: your frontend, e.g. `https://my-app.netlify.app`
   - Redirect URLs: `https://my-app.netlify.app/**` and `http://localhost:4200/**`
5. **Email sign-up:** Authentication → Sign In / Providers → Email: keep **Confirm email** on. Supabase's built-in
   email sender allows only a few emails per hour; configure custom SMTP for real traffic.
6. **Google sign-in:** create an OAuth client (Web application) in Google Cloud Console → APIs & Services →
   Credentials, with authorized redirect URI `https://<project-ref>.supabase.co/auth/v1/callback`. Paste its client
   ID and secret into Authentication → Sign In / Providers → Google and enable it.

### Useful commands

| Where | Command | What it does |
| --- | --- | --- |
| backend | `npm run dev` | Run the API from TypeScript sources with auto-reload |
| backend | `npm test` | Run the test suite |
| backend | `npm run typecheck` | Type-check sources and tests |
| backend | `npm run build` / `npm start` | Compile to `dist/` and run the compiled server |
| backend | `npm run models` | List models available to your API key |
| frontend | `npm start` | Dev server |
| frontend | `npx ng test --watch=false` | Unit tests |
| frontend | `npm run build` | Production build (reads `API_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) |

## Configuration

Backend environment variables (see `src/backend/.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_PROVIDER` | `gemini` | `gemini` or `groq` |
| `LLM_API_KEY` | (none) | Required. API key for the chosen provider |
| `LLM_MODEL` | `gemini-3.5-flash` (gemini), `openai/gpt-oss-120b` (groq) | Main chat model |
| `LLM_FALLBACK_MODELS` | `gemini-3.5-flash-lite` (gemini), `openai/gpt-oss-20b` (groq) | Comma-separated models tried when the main one is busy or out of quota; empty disables |
| `LLM_BASE_URL` | provider preset | Use another OpenAI-compatible API |
| `ALLOWED_ORIGINS` | `http://localhost:4200` | CORS allow-list, comma-separated (e.g. `https://my-app.netlify.app,http://localhost:4200`). Entries are normalized (quotes, trailing slashes and paths are ignored), `*` matches one hostname label (e.g. `https://*--my-app.netlify.app` for Netlify deploy previews), and blocked origins are logged as `[cors] Blocked origin ...` |
| `RATE_LIMIT_PER_MINUTE` | `20` | Per-IP limit on `/api/chat` |
| `SUPABASE_URL` | (none) | Required. `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | (none) | Required. Secret key (`sb_secret_...`) or legacy `service_role` key; server-side only |
| `DAILY_USER_LIMIT` | `50` | Messages per user per day (resets 00:00 UTC) |
| `DAILY_GLOBAL_LIMIT` | `500` | Messages for the whole app per day; keep it under your LLM free-tier quota |
| `AUTH_DISABLED` | `false` | `true` skips sign-in. Local development only |
| `SYSTEM_PROMPT` | generic assistant | System prompt sent with every request |
| `PORT` | `3000` | Set automatically on Render |

If `SUPABASE_URL` or `SUPABASE_SECRET_KEY` is missing (and `AUTH_DISABLED` is not `true`), the chat answers 503:
auth fails closed instead of leaving the API open. `/api/health` reports `"auth": "supabase" | "not-configured" | "disabled"`.

Frontend build variables (Netlify/Vercel settings, or `src/frontend/.env` locally). They are baked in at build time,
so redeploy the frontend after changing them:

| Variable | Purpose |
| --- | --- |
| `API_URL` | The backend's public URL, e.g. `https://my-api.onrender.com` |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key (`sb_publishable_...`) or legacy anon key. Public by design; the build refuses a secret key |

## Deployment

### 1. Backend on Render (free)

1. Push the repository to GitHub.
2. In Render: **New → Blueprint**, select the repo (it reads `render.yaml`).
3. Set `LLM_API_KEY`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and, once the frontend exists, `ALLOWED_ORIGINS`
   (e.g. `https://your-app.netlify.app`, no trailing slash).
4. Check `https://<service>.onrender.com/api/health`.

Free Render services sleep after about 15 minutes idle, so the first request afterwards can take 30 s or more.

### 2. Frontend on Vercel or Netlify (free)

- **Vercel:** New Project → import the repo → set **Root Directory** to `src/frontend` → add `API_URL`,
  `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` → Deploy.
- **Netlify:** Add new site → import the repo, leave Base directory empty (the root `netlify.toml` configures it) →
  add `API_URL`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` → Deploy.

Then add the frontend URL to Supabase's Site URL and Redirect URLs (see [Supabase setup](#supabase-setup)).

## Notes and limitations

- On Gemini's free tier, Google may use prompts and responses to improve its products; avoid sending sensitive data.
- Free-tier quotas and model names change over time; run `npm run models` and adjust `LLM_MODEL` if needed.
- Conversations live only in the browser tab; nothing is stored server-side.
- A CORS error in the browser almost always means `ALLOWED_ORIGINS` does not list the frontend's origin; check the
  backend logs for `[cors] Blocked origin` and `[startup] Allowed origins`.
- A request counts against the daily limit once it passes validation, even if the LLM call then fails.

## Roadmap

- Persisted conversation history
- Markdown and code rendering in answers
