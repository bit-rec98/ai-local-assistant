# Development

## Prerequisites

- Node.js **22.18 or newer**: the backend runs TypeScript directly through Node's built-in type stripping.
- A Gemini API key from https://aistudio.google.com/apikey.
- A Supabase project (see [Deployment → Supabase](deployment.md#1-supabase)). A separate project for development
  keeps test accounts out of production.

## Run locally

```bash
# Backend → http://localhost:3000
cd src/backend
cp .env.example .env          # LLM_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY
npm install
npm run dev                   # watches and restarts on changes

# Frontend → http://localhost:4200 (second terminal)
cd src/frontend
cp .env.example .env          # SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY (API_URL defaults to localhost:3000)
npm install
npm start
```

For Supabase redirects to work locally, `http://localhost:4200/**` must be in the project's Redirect URLs and
`http://localhost:4200` in the backend's `ALLOWED_ORIGINS` (the default).

## Scripts

| Where | Command | What it does |
| --- | --- | --- |
| backend | `npm run dev` | Run from TypeScript sources with auto-reload and `.env` |
| backend | `npm test` | Run all `node:test` suites |
| backend | `npm run typecheck` | Strict type-check of sources and tests |
| backend | `npm run build` / `npm start` | Compile to `dist/` / run the compiled server (what Render does) |
| backend | `npm run models` | List the models the LLM API key can use, marking the configured ones |
| frontend | `npm start` | Generate the dev environment and start `ng serve` |
| frontend | `npm run build` | Generate the production environment and build to `dist/frontend/browser` |
| frontend | `npx ng test --watch=false` | Unit tests (needs Chrome; set `CHROME_BIN` if it is not found) |
| frontend | `npm run test:ci` | Unit tests once in headless Chrome, as CI runs them |
| repo root | `src/backend/supabase/tests/run.sh` | Database tests on a throwaway Postgres (needs the PostgreSQL server binaries; set `PG_BINDIR` if not found) |

## Testing strategy

The tests focus on behavior that would be expensive to discover in production: security checks, failure handling,
and the streaming protocol.

**Backend** (`src/backend/test`, no network or real keys needed):

- **API**: streaming relay, system prompt injection, payload validation, error-status mapping, CORS allow/deny
  and preflight.
- **Auth**: real ES256 tokens are signed in the test and verified against a local JWKS server. Forged, expired,
  foreign-issuer, anonymous, `anon`-role and `alg: none` tokens are rejected; the legacy HS256 path is covered;
  the API fails closed when unconfigured.
- **Quotas**: per-user and global limits; correct RPC headers for new and legacy Supabase keys; 429 end to end.
- **LLM fallback**: retry on 503, skip on 429, no retry on 400, fallback order.
- **Config and origins**: provider presets, origin normalization, wildcard scoping, over-broad wildcard detection,
  bounded logging.

Fakes are injected through `createApp(config, { fetchImpl, verifyToken, quotaStore })` instead of mocking modules,
so tests exercise the real HTTP stack on an ephemeral port.

**Database** (`src/backend/supabase/tests/run.sh`, needs the PostgreSQL server binaries): Row Level Security,
grants, limits and triggers of the migrations, as two users and as `anon`. See [security](security.md#database-tests).

**Frontend**: chat streaming state, saved conversations, error handling, quota display, route guards, and Markdown rendering
including injection attempts.

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request and push to `development` and `main`:

- **Backend:** `npm ci`, `npm run typecheck`, `npm test`, `npm run build`.
- **Frontend:** `npm ci`, `npm run test:ci` (headless Chrome), and a production build with placeholder settings.
- **Database:** `src/backend/supabase/tests/run.sh` with the PostgreSQL that GitHub's Ubuntu runners include: all
  migrations applied twice, then the RLS, grant and limit checks.

The three jobs run in parallel, and a newer push cancels a run still in progress. The README badge shows the status
of `development`.

## Dependency updates

`.github/dependabot.yml` opens update PRs once a month for the backend, the frontend and the GitHub Actions used by
CI. They target `development`, so CI checks each one like any other PR. Minor and patch updates are grouped into one
PR per app, and Angular packages always move together. Angular major versions are skipped: they need `ng update`,
which also migrates code, so they are done by hand one major at a time.

Security alerts and security update PRs are a repository setting (**Settings → Advanced Security → Dependabot**)
and do not depend on this file.

## Git workflow

- `main`: deployed; `development`: integration branch; short-lived feature branches (`feat/…`, `fix/…`,
  `docs/…`) merged into `development` through pull requests.
- Commits follow [Conventional Commits](https://www.conventionalcommits.org/): `feat(backend): …`,
  `fix(frontend): …`, `docs: …`, `build: …`, `chore: …`.
- Never commit `.env` files or generated `environment.*.ts` files (both are git-ignored).
