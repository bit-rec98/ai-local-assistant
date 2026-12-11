# Security

This is a public demo that spends a real (free-tier) LLM quota, so the main risks are **abuse** (someone using the
API as a free LLM, or draining the quota) and **leaked credentials**. The design assumes the source code is public:
nothing relies on hiding how it works.

## Threat model

| Threat | Mitigation |
| --- | --- |
| Anonymous scripts calling `/api/chat` | Every call needs a Supabase access token, verified by signature, issuer, audience, role and expiry |
| Forged or foreign tokens | Signature checked against the project's public keys (JWKS); `alg: none`, other projects, `anon` role and anonymous users rejected (covered by tests) |
| Mass account creation | Email confirmation required; Google accounts are pre-verified; Supabase rate-limits auth emails |
| One account draining the LLM quota | Per-user daily limit (default 50), counted atomically in Postgres |
| Many accounts draining the LLM quota | App-wide daily cap (default 500), below the provider's free daily quota |
| Request floods | 20 requests/minute per IP on `/api/chat`; body limited to 100 kB; conversation size limits |
| Other websites using visitors' browsers | CORS allow-list with explicit 403 for unknown origins; `cors` re-checks the list as defense in depth |
| Prompt-injected system instructions | Clients cannot send `system` messages; the server adds its own system prompt |
| HTML/script injection through model output | Markdown is converted, then sanitized by DOMPurify with a tag allow-list: no scripts, event handlers, styles, forms, iframes, SVG or images; `javascript:` links removed (covered by tests) |
| Prompt-crafted tracking pixels | Images are not rendered at all, so answers cannot make the browser fetch third-party URLs |
| Open redirect after sign-in | The `redirect` parameter is accepted only as a same-site path |
| LLM API key exposure | Key exists only on the backend (Render env var); the browser never sees it |
| Supabase secret key exposure | Backend-only; the frontend build refuses to bundle a secret key |
| Quota table tampering from browsers | RLS enabled with no policies; function `EXECUTE` granted to `service_role` only |
| Misconfiguration leaving the API open | Fails closed: missing Supabase settings → 503. Opt-out only via explicit `AUTH_DISABLED=true`, logged loudly |
| Log flooding / memory growth via crafted headers | Attacker-controlled values are quoted and truncated in logs; logged blocked origins capped at 100 |
| Over-broad CORS wildcards (e.g. `https://*.netlify.app`) | Startup warning for wildcards covering a whole shared hosting domain |

## Secrets inventory

| Secret | Lives in | Never in |
| --- | --- | --- |
| `LLM_API_KEY` (Gemini) | Render env, local `src/backend/.env` | Git, frontend |
| `SUPABASE_SECRET_KEY` | Render env, local `src/backend/.env` | Git, frontend, Netlify |
| Google OAuth client secret | Supabase dashboard (Google provider) | Git, Render, Netlify |
| `SUPABASE_PUBLISHABLE_KEY` | Netlify env, frontend bundle | Not a secret by design; it only grants what RLS allows |

`.env` files are git-ignored in both apps; the `.env.example` files contain no values.

## What is deliberately public

- The **quota schema and function** (`src/backend/supabase/migrations`). Protection comes from RLS and grants, not
  from secrecy.
- The **auth design** described in these docs. The security of signed tokens does not depend on the verifier's code
  being private.

## Known limitations

- **Quota is spent on failed answers**: a request is counted once validated, even if the LLM then fails.
- **Per-IP limits are weak against distributed abuse**: the per-user and global quotas are the real backstop.
- **Supabase's built-in email sender** is heavily rate-limited, which helps against sign-up spam but limits
  legitimate sign-ups. A custom SMTP provider is needed for real traffic.
- **No CAPTCHA** on sign-up. Supabase supports hCaptcha and Cloudflare Turnstile if spam sign-ups appear.
- **Free-tier provider terms**: on Gemini's free tier, Google may use prompts to improve its products. Users are
  told answers may be inaccurate, but should not send sensitive data.
- **Sessions in `localStorage`** (supabase-js default): readable by any script on the page. Acceptable here because
  model output is sanitized before rendering and the app loads no third-party scripts.
