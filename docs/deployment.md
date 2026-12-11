# Deployment

Everything runs on free tiers:

| Piece | Service | Deploys from |
| --- | --- | --- |
| Frontend | Netlify (Vercel also supported) | Git branch, on push |
| Backend | Render web service (free instance) | Git branch, on push |
| Auth + database | Supabase project | Dashboard + SQL migration |
| Google sign-in | Google Cloud OAuth client | Dashboard |
| LLM | Google AI Studio API key (Gemini) | Dashboard |

Set them up in this order: each step needs a URL or key from the previous one.

## 1. Supabase

1. Create a free project at https://supabase.com.
2. **SQL Editor → New query**: paste each migration, in order, and **Run** it:
   - [`20261207000000_daily_chat_quota.sql`](../src/backend/supabase/migrations/20261207000000_daily_chat_quota.sql): daily quotas
   - [`20261211000000_chat_history.sql`](../src/backend/supabase/migrations/20261211000000_chat_history.sql): saved conversations

   Both are safe to run again.
3. **Project Settings → API Keys**: note the project URL, the **publishable** key (frontend) and the **secret**
   key (backend only).
4. **Authentication → Sign In / Providers → Email**: keep **Confirm email** on.

## 2. Backend on Render

**New → Web Service** (or **New → Blueprint**, which reads `render.yaml`):

| Field | Value |
| --- | --- |
| Root Directory | `src/backend` |
| Build Command | `npm ci && npm run build` |
| Start Command | `npm start` |
| Instance Type | Free |
| Health Check Path | `/api/health` |

Set the environment variables from the [configuration reference](#configuration-reference). Leave
`ALLOWED_ORIGINS` as `http://localhost:4200` until the frontend URL exists.

Check `https://<service>.onrender.com/api/health`. It should show `"auth":"supabase"`.

Free instances sleep after about 15 minutes idle; the first request after that takes 30–60 s while the service
wakes up.

## 3. Frontend on Netlify

**Add new site → Import an existing project** → select the repo:

| Field | Value |
| --- | --- |
| Base directory | **leave empty**; the root `netlify.toml` sets `src/frontend`, the build command, the publish directory, Node 22, and the SPA redirect |
| Environment variables | `API_URL`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` |

If you set Base directory to `src/frontend` in the UI, Netlify looks for `netlify.toml` there, misses the SPA
redirect, and deep links like `/chat` return 404.

**Vercel alternative:** import the repo, set Root Directory to `src/frontend` (`vercel.json` handles the rest), and
add the same three variables.

Frontend variables are baked in at build time: after changing one, trigger a new deploy.

## 4. Connect the pieces

1. **Render** → `ALLOWED_ORIGINS` = `https://ai-webassistant.netlify.app` (scheme + host, no trailing slash;
   append `,http://localhost:4200` for local development).
2. **Supabase → Authentication → URL Configuration**:
   - Site URL: `https://ai-webassistant.netlify.app`
   - Redirect URLs: `https://ai-webassistant.netlify.app/**`, `http://localhost:4200/**`
3. **Google sign-in**:
   1. Google Cloud Console → Google Auth Platform: External audience, app name, support email; scopes `openid`,
      `email`, `profile` only.
   2. **Clients → Create client → Web application**.
      - JavaScript origins: the frontend URL (and `http://localhost:4200`).
      - Redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
   3. Paste the client ID and secret into Supabase → Sign In / Providers → Google, and enable it.
   4. Audience → add test users, or **Publish app** to allow any Google account. Basic scopes need no
      verification.

## 5. Verify

1. `GET /api/health` → `{"status":"ok", ..., "auth":"supabase"}`.
2. Open the site in a private window → **Create account** → confirm the email → sign in → send a message.
3. **Continue with Google** → lands on `/chat` signed in.
4. Render logs show `[http] POST "/api/chat" 200 …` and no `[cors]`, `[auth]` or `[quota]` errors.

## Configuration reference

### Backend (Render / `src/backend/.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `LLM_PROVIDER` | `gemini` | `gemini` or `groq` |
| `LLM_API_KEY` | (none) | **Required.** Provider API key |
| `LLM_MODEL` | provider preset | Main model (`npm run models` lists what the key can use) |
| `LLM_FALLBACK_MODELS` | provider preset | Comma-separated fallbacks; empty disables |
| `LLM_BASE_URL` | provider preset | Any other OpenAI-compatible API |
| `SUPABASE_URL` | (none) | **Required.** `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | (none) | **Required.** `sb_secret_…` (or legacy `service_role`) |
| `DAILY_USER_LIMIT` | `50` | Messages per user per day (UTC) |
| `DAILY_GLOBAL_LIMIT` | `500` | Messages per day for the whole app |
| `ALLOWED_ORIGINS` | `http://localhost:4200` | CORS allow-list, comma-separated; normalized; `*` wildcards per hostname label |
| `RATE_LIMIT_PER_MINUTE` | `20` | Per-IP limit on `/api/chat` |
| `SYSTEM_PROMPT` | generic assistant | System prompt for every conversation |
| `NODE_VERSION` | (Render) `22` | Node version on Render |
| `AUTH_DISABLED` | `false` | `true` skips sign-in. **Local development only** |
| `PORT` | `3000` | Set by Render automatically |

### Frontend (Netlify / `src/frontend/.env`)

| Variable | Purpose |
| --- | --- |
| `API_URL` | Backend URL, e.g. `https://ai-webassistant.onrender.com` (no trailing slash, no `/api`) |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Publishable key; the build refuses secret keys |

## Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Browser: "blocked by CORS policy … No 'Access-Control-Allow-Origin'" | Frontend origin not in `ALLOWED_ORIGINS`, or the backend is asleep or crashed | Check Render logs for `[cors] Blocked origin` vs `[startup] Allowed origins`; a preflight with a bogus origin should return 403 on current code |
| Chat says "Could not reach the server" | Render instance waking up, or wrong `API_URL` | Retry after ~30 s; check the request URL in DevTools → Network |
| Site calls `localhost:3000` in production | `API_URL` missing at build time | Set it on Netlify and redeploy |
| Chat answers "Sign-in is not configured on the server." | Render missing `SUPABASE_URL` / `SUPABASE_SECRET_KEY` | Set both; `/api/health` should then show `"auth":"supabase"` |
| Every message: "Your session has expired" | Frontend and backend point to different Supabase projects | Make `SUPABASE_URL` identical on Netlify and Render |
| "Could not check your usage limit" + `[quota]` 404 in logs | Migration not run | Run the SQL migration in Supabase |
| "Not saved: Could not save this conversation." / sidebar stays empty | Chat history migration not run | Run `20261211000000_chat_history.sql` in Supabase |
| Google: `redirect_uri_mismatch` | Google client redirect URI ≠ Supabase callback | Use exactly `https://<project-ref>.supabase.co/auth/v1/callback` |
| Google: "Access blocked … verification process" | OAuth app in Testing and user is not a test user | Add the test user or publish the app |
| After Google or email links you land on `/` or `localhost` | Frontend URL not in Supabase Redirect URLs | Add `https://<site>/**` |
| "The AI model is busy right now" | Gemini free-tier overload persisted through retry and fallback | Try again; adjust `LLM_MODEL` / `LLM_FALLBACK_MODELS` |
| Fix merged but behavior unchanged | Render deploys a different branch, or the build failed and the old version kept running | Render → Events shows the live commit; Settings shows the deploy branch |
