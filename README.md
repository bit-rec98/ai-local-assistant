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
- **Abuse limits for a public demo**: CORS allow-list, per-IP rate limiting, and size limits on conversations.
- **Free to host**: designed for Render (API) plus Vercel or Netlify (frontend) free tiers.

## Architecture

```
┌────────────────────────┐   POST /api/chat    ┌──────────────────────┐   chat/completions   ┌─────────────────┐
│ Angular 18 SPA         │ ──────────────────▶ │ Express 5 API        │ ───────────────────▶ │ Gemini (default)│
│ Vercel / Netlify       │ ◀── SSE stream ──── │ Render               │ ◀── SSE stream ───── │ or Groq         │
└────────────────────────┘                     └──────────────────────┘                      └─────────────────┘
```

1. The chat page sends the whole conversation (`{ messages: [{ role, content }] }`) to `POST /api/chat`.
2. The API validates it, adds the system prompt, and calls the provider with `stream: true`.
3. Each text chunk is forwarded to the browser as an SSE event `data: {"delta": "..."}`, ending with `data: [DONE]`.
   Errors before streaming starts return JSON with a 4xx/5xx status; errors mid-stream arrive as `event: error`.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Angular 18 (standalone components, signals), TypeScript, SCSS |
| Backend | Node.js ≥ 22.18, Express 5, TypeScript (compiled with `tsc`; run directly in dev via Node type stripping) |
| LLM | Google Gemini API (OpenAI-compatible endpoint); Groq as an alternative |
| Tests | `node:test` (backend), Jasmine + Karma (frontend) |
| Hosting | Render (backend), Vercel or Netlify (frontend) |

## Project structure

```
.
├── src/
│   ├── backend/                  Express API (TypeScript)
│   │   ├── src/
│   │   │   ├── server.ts         Entry point: loads config, starts HTTP server
│   │   │   ├── app.ts            Routes, CORS, rate limiting, SSE streaming
│   │   │   ├── llm.ts            Provider client, retry and model fallback
│   │   │   ├── config.ts         Environment variables and provider presets
│   │   │   ├── validation.ts     Request validation and limits
│   │   │   ├── types.ts          Shared types
│   │   │   └── list-models.ts    `npm run models`: lists models your key can use
│   │   ├── test/                 API, config and fallback tests
│   │   └── .env.example
│   └── frontend/                 Angular app
│       ├── src/app/
│       │   ├── pages/chat/       Chat UI
│       │   ├── core/services/    ChatService (streaming client), auth (planned)
│       │   └── layout/           Header and footer
│       ├── scripts/set-env.ts    Injects API_URL into the production build
│       └── vercel.json
├── render.yaml                   Render blueprint for the backend
└── netlify.toml                  Netlify config for the frontend
```

## Getting started

Requirements: Node.js 22.18 or newer, and a free Gemini API key from https://aistudio.google.com/apikey.

```bash
# Backend: http://localhost:3000
cd src/backend
cp .env.example .env          # paste your key into LLM_API_KEY
npm install
npm run models                # optional: check which models your key can use
npm run dev

# Frontend: http://localhost:4200 (in a second terminal)
cd src/frontend
npm install
npm start
```

Open http://localhost:4200/chat.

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
| frontend | `npm run build` | Production build (reads `API_URL`) |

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
| `SYSTEM_PROMPT` | generic assistant | System prompt sent with every request |
| `PORT` | `3000` | Set automatically on Render |

Frontend build variable: `API_URL`, the backend's public URL. It is baked in at build time, so redeploy the
frontend if it changes.

## Deployment

### 1. Backend on Render (free)

1. Push the repository to GitHub.
2. In Render: **New → Blueprint**, select the repo (it reads `render.yaml`).
3. Set `LLM_API_KEY` and, once the frontend exists, `ALLOWED_ORIGINS` (e.g. `https://your-app.vercel.app`,
   no trailing slash).
4. Check `https://<service>.onrender.com/api/health`.

Free Render services sleep after about 15 minutes idle, so the first request afterwards can take 30 s or more.

### 2. Frontend on Vercel or Netlify (free)

- **Vercel:** New Project → import the repo → set **Root Directory** to `src/frontend` → add
  `API_URL=https://<service>.onrender.com` → Deploy.
- **Netlify:** Add new site → import the repo (the root `netlify.toml` configures it) → add `API_URL` → Deploy.

## Notes and limitations

- On Gemini's free tier, Google may use prompts and responses to improve its products; avoid sending sensitive data.
- Free-tier quotas and model names change over time; run `npm run models` and adjust `LLM_MODEL` if needed.
- Conversations live only in the browser tab; nothing is stored server-side.
- A CORS error in the browser almost always means `ALLOWED_ORIGINS` does not list the frontend's origin; check the
  backend logs for `[cors] Blocked origin` and `[startup] Allowed origins`.
- Login and registration pages are scaffolded but not implemented yet, and are hidden from the navigation.

## Roadmap

- User accounts and authentication
- Persisted conversation history
- Markdown and code rendering in answers
