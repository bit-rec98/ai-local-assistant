# AI Assistant: project documentation

AI Assistant is a full-stack demo project: a chat web app where signed-in users talk to a large language model
whose answers stream in as they are generated. It is built to be deployed entirely on free tiers and to stay
safe to leave public.

Live demo: https://ai-webassistant.netlify.app

## Contents

| Document | What it covers |
| --- | --- |
| [Architecture](architecture.md) | Components, request lifecycle, repository layout, tech stack |
| [Backend](backend.md) | Express API reference, middleware pipeline, LLM provider layer with retry and fallback |
| [Authentication and quotas](authentication.md) | Supabase Auth (email + Google), token verification, daily usage limits |
| [Frontend](frontend.md) | Angular app structure, streaming chat client, auth pages and guards, build-time config |
| [Security](security.md) | Threat model, mitigations, and known limitations |
| [Deployment](deployment.md) | Render, Netlify/Vercel, Supabase and Google setup; configuration reference; troubleshooting |
| [Development](development.md) | Local setup, scripts, testing strategy, Git workflow |
| [Decision log](decisions.md) | Why each major technical choice was made, and the alternatives considered |

## What this project demonstrates

- **Streaming LLM responses end to end**: provider stream → Express → Server-Sent Events → incremental UI updates.
- **Provider-agnostic AI integration**: one OpenAI-compatible client for Google Gemini and Groq, with automatic
  retry and model fallback when a model is overloaded or out of quota.
- **Authentication without running an auth server**: Supabase Auth in the browser; the API verifies signed JWTs
  locally against the project's public keys.
- **Abuse protection for a public demo**: sign-in requirement, per-user and global daily quotas enforced atomically
  in Postgres, per-IP rate limiting, CORS allow-list, input limits; fails closed when misconfigured.
- **Production habits on a small codebase**: strict TypeScript, automated backend and frontend tests run in
  CI on every pull request, conventional commits, deploy-from-branch hosting, and operational logging designed for debugging.
