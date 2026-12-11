# Architecture

## Components

```mermaid
flowchart LR
    U[User's browser<br/>Angular 22 SPA<br/>Netlify] -- "POST /api/chat<br/>Bearer token" --> A[Express 5 API<br/>TypeScript<br/>Render]
    A -- "SSE stream" --> U
    U -- "sign-up / sign-in<br/>(supabase-js)" --> S[(Supabase<br/>Auth + Postgres)]
    A -- "verify JWT (JWKS)<br/>consume_chat_quota()" --> S
    A -- "chat/completions<br/>stream: true" --> L[LLM provider<br/>Gemini default<br/>Groq optional]
    U -. "Continue with Google" .-> G[Google OAuth]
    G -. callback .-> S
```

| Component | Hosting | Responsibility |
| --- | --- | --- |
| Frontend (`src/frontend`) | Netlify (or Vercel), static | UI, sign-in flows through supabase-js, streaming chat client |
| Backend (`src/backend`) | Render free web service | Verifies users, enforces limits, calls the LLM, streams answers |
| Supabase | Supabase free project | User accounts (email + password, Google), Postgres for usage quotas |
| LLM provider | Google Gemini API (free tier) | Generates the answers; Groq can be swapped in by configuration |

The browser never talks to the LLM provider and never sees its API key. The backend never sees passwords: sign-in
happens between the browser and Supabase, and the backend only receives a signed access token.

## Request lifecycle: sending a chat message

```mermaid
sequenceDiagram
    participant B as Browser (ChatService)
    participant A as API (Express)
    participant S as Supabase
    participant L as Gemini

    B->>B: supabase.auth.getSession() → access token (refreshed if needed)
    B->>A: OPTIONS /api/chat (CORS preflight)
    A-->>B: 204 + Access-Control-Allow-Origin
    B->>A: POST /api/chat {messages} + Authorization: Bearer <token>
    A->>A: request log, origin check, per-IP rate limit
    A->>S: fetch JWKS (cached) and verify token signature, issuer, audience, role
    A->>A: validate messages (count, size, roles)
    A->>S: rpc consume_chat_quota(user, limits)
    S-->>A: {allowed: true, remaining: N}
    A->>L: POST chat/completions (system prompt + messages, stream: true)
    L-->>A: SSE chunks
    A-->>B: 200 text/event-stream, X-Quota-Remaining: N<br/>data: {"delta": "..."} … data: [DONE]
    B->>B: append each delta to the last assistant message
```

If the main model answers 503 (overloaded) before any text is sent, the API waits briefly and retries once, then
falls back to the next configured model. See [Backend → LLM provider layer](backend.md#llm-provider-layer).

## Repository layout

```
.
├── docs/                         Project documentation (this folder)
├── src/
│   ├── backend/                  Express API (TypeScript)
│   │   ├── src/
│   │   │   ├── server.ts         Entry point: loads config, logs settings, starts HTTP server
│   │   │   ├── app.ts            Middleware pipeline and routes
│   │   │   ├── auth.ts           Supabase access-token verification
│   │   │   ├── quota.ts          Daily quotas (Supabase RPC; in-memory for local dev)
│   │   │   ├── llm.ts            OpenAI-compatible streaming client, retry and model fallback
│   │   │   ├── origins.ts        CORS origin normalization and matching
│   │   │   ├── validation.ts     Request validation and size limits
│   │   │   ├── config.ts         Environment variables and provider presets
│   │   │   ├── types.ts          Shared types
│   │   │   └── list-models.ts    `npm run models`: lists models an API key can use
│   │   ├── supabase/migrations/  SQL: quota table and function; chat history tables and RLS
│   │   ├── supabase/tests/       Database tests: RLS, grants and limits on a throwaway Postgres
│   │   └── test/                 node:test suites (API, auth, quotas, CORS, fallback)
│   └── frontend/                 Angular 22 app
│       ├── src/app/
│       │   ├── core/services/    AuthService + guards, ChatService (streaming client), ChatHistoryService
│       │   ├── pages/            home, chat, login, register, reset-password, about, contact
│       │   └── layout/           header (navigation, account) and footer
│       ├── scripts/set-env.ts    Generates environment files from build variables
│       └── vercel.json
├── render.yaml                   Render blueprint for the backend
└── netlify.toml                  Netlify build config for the frontend
```

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Angular 22 (standalone components, signals, built-in control flow), TypeScript, SCSS |
| Auth (client) | `@supabase/supabase-js` |
| Backend | Node.js ≥ 22.18, Express 5, TypeScript (strict), `jose`, `cors`, `express-rate-limit` |
| Data | Supabase Postgres (quota table and PL/pgSQL function) |
| LLM | Google Gemini via its OpenAI-compatible endpoint; Groq as an alternative |
| Tests | `node:test` (backend), Vitest with jsdom (frontend) |
| Hosting | Render (API), Netlify or Vercel (frontend), Supabase (auth + DB) |

See the [decision log](decisions.md) for why each of these was chosen.
