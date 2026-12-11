# AI Assistant

[![CI](https://github.com/bit-rec98/ai-local-assistant/actions/workflows/ci.yml/badge.svg?branch=development)](https://github.com/bit-rec98/ai-local-assistant/actions/workflows/ci.yml)

A full-stack chat assistant: sign in with Google or email, ask anything, and watch the answer stream in as the model
writes it. Built as a portfolio project to show an end-to-end, secure, free-to-host LLM integration.

**Live demo:** https://ai-webassistant.netlify.app

## Highlights

- **Streaming answers** from Google Gemini, relayed token by token through an Express API over Server-Sent Events,
  rendered as Markdown with syntax-highlighted, copyable code blocks (sanitized against injected HTML).
- **Saved conversations**: a sidebar to reopen, continue or delete past chats, stored in Postgres and isolated per
  user by Row Level Security (tested against a real database).
- **Provider-agnostic**: one OpenAI-compatible client for Gemini or Groq, with automatic retry and model fallback
  when a free-tier model is overloaded or out of quota.
- **Sign-in with Supabase Auth**: email + password (with email confirmation) or Google; the API verifies JWTs
  locally against the project's public keys.
- **Built to stay public**: per-user and global daily quotas enforced atomically in Postgres, rate limiting, CORS
  allow-list, input limits, and auth that fails closed when misconfigured.
- **Free to run**: Netlify (frontend), Render (API), Supabase (auth + database), Gemini free tier.
- **Tested in CI**: strict TypeScript across both apps; backend tests sign and verify real JWTs, frontend tests
  feed injection payloads to the Markdown renderer, database tests attack the Row Level Security as a second user;
  every pull request runs them on GitHub Actions.

## Architecture

```
Angular SPA (Netlify) ──POST /api/chat + JWT──▶ Express API (Render) ──stream──▶ Gemini / Groq
        │                ◀──── SSE stream ────────────┘   │
        └──── sign-in ────▶ Supabase Auth + Postgres ◀────┘ verify token, count daily quota
```

More detail in [docs/architecture.md](docs/architecture.md).

## Tech stack

Angular 18 · TypeScript · Node.js 22 · Express 5 · Supabase (Auth, Postgres) · `jose` · Google Gemini API ·
Server-Sent Events · `node:test` · Jasmine/Karma · Netlify · Render

## Quick start

Requirements: Node.js 22.18+, a [Gemini API key](https://aistudio.google.com/apikey), and a Supabase project with
the [SQL migrations](src/backend/supabase/migrations) applied (daily quotas and chat history).

```bash
# Backend → http://localhost:3000
cd src/backend && cp .env.example .env   # LLM_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY
npm install && npm run dev

# Frontend → http://localhost:4200
cd src/frontend && cp .env.example .env  # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY
npm install && npm start
```

Tests: `npm test` in `src/backend`, and `npx ng test --watch=false` in `src/frontend`.

## Documentation

| | |
| --- | --- |
| [Architecture](docs/architecture.md) | Components, request lifecycle, repository layout |
| [Backend](docs/backend.md) | API reference, middleware pipeline, LLM retry and fallback |
| [Authentication and quotas](docs/authentication.md) | Supabase Auth flows, token verification, daily limits |
| [Frontend](docs/frontend.md) | Angular structure, streaming client, guards, build-time config |
| [Security](docs/security.md) | Threat model, secrets, known limitations |
| [Deployment](docs/deployment.md) | Render, Netlify, Supabase, Google OAuth; configuration; troubleshooting |
| [Development](docs/development.md) | Local setup, scripts, testing strategy, Git workflow |
| [Decision log](docs/decisions.md) | Why each technical choice was made |

## Notes

- Answers come from an LLM and may be inaccurate. On Gemini's free tier, Google may use prompts to improve its
  products, so avoid sending sensitive information.
- Each account can send a limited number of messages per day (default 50, reset at 00:00 UTC).
