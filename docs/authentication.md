# Authentication and quotas

The chat spends a real (free-tier) LLM quota, so it must not be callable by anyone on the internet. Three layers
protect it:

1. **Sign-in required**: every `/api/chat` call needs a valid Supabase access token.
2. **Costly-to-fake accounts**: email sign-ups must confirm their address; Google accounts are already verified.
3. **Daily quotas**: per user and for the whole app, so one account (or many) cannot drain the LLM quota.

## Sign-in flows (frontend)

All flows run between the browser and Supabase Auth through `AuthService`
(`src/frontend/src/app/core/services/auth/auth.service.ts`), which wraps `supabase-js`. The backend never handles
passwords.

| Flow | How it works |
| --- | --- |
| Register (email) | `signUp()` → Supabase emails a confirmation link → the link returns to `/chat`, signed in |
| Sign in (email) | `signInWithPassword()`; unconfirmed emails are refused with a clear message |
| Continue with Google | `signInWithOAuth({ provider: 'google' })` → Google consent → Supabase callback → back to `/chat` |
| Forgot password | `resetPasswordForEmail()` → link to `/reset-password` → `updateUser({ password })` |
| Sign out | `signOut()` clears the session and returns to `/login` |

`supabase-js` stores the session in `localStorage` and refreshes the access token automatically. Before every API
call, `AuthService.accessToken()` asks for the current session, which returns a fresh token.

### Route guards

| Guard | Applied to | Behavior |
| --- | --- | --- |
| `authGuard` | `/chat` | Waits for the session to load; signed-out users go to `/login?redirect=/chat` |
| `guestGuard` | `/login`, `/register` | Signed-in users go to `/chat` |

After sign-in, the user returns to the `redirect` path only if it is a same-site path (it starts with `/` but not
`//`), so the parameter cannot send users to another site (open-redirect protection).

If the API answers 401 (for example, the user was deleted or the session revoked), `ChatService` signs out locally
and redirects to `/login?expired=1`, which shows "Your session has expired".

## Token verification (backend)

`src/backend/src/auth.ts` verifies the `Authorization: Bearer` token on every chat request:

- **Asymmetric keys** (default for new Supabase projects): the signature is verified locally with `jose` against
  the project's public keys at `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`. Keys are cached,
  so most requests need no network call to Supabase.
- **Legacy HS256 projects**: following Supabase's guidance, the token is checked by calling
  `GET /auth/v1/user` instead of sharing the JWT secret with the API.

A token is accepted only if all of these hold:

| Check | Rejects |
| --- | --- |
| Valid signature from the project's key | Forged tokens, tokens signed with `alg: none` |
| `iss` = `https://<project-ref>.supabase.co/auth/v1` | Tokens from other Supabase projects |
| `aud` = `authenticated`, `role` = `authenticated` | Public `anon` keys used as tokens |
| Not expired | Stolen tokens after their (short) lifetime |
| `is_anonymous` is not `true` | Anonymous sign-ins, if ever enabled in Supabase |

Auth **fails closed**: if `SUPABASE_URL` or `SUPABASE_SECRET_KEY` is missing, `/api/chat` answers 503 instead
of running unprotected. The only way to skip auth is the explicit `AUTH_DISABLED=true`, meant for local development
and announced with a warning in the logs.

## Daily quotas

Limits are set by `DAILY_USER_LIMIT` (default 50 messages per user per day) and `DAILY_GLOBAL_LIMIT` (default 500
per day for the whole app, kept below the LLM's free-tier daily quota). Days reset at 00:00 UTC.

### Storage

Counters live in Supabase Postgres, not in the API's memory, because Render's free instances restart whenever they
wake from sleep. The schema is in
[`src/backend/supabase/migrations/20261207000000_daily_chat_quota.sql`](../src/backend/supabase/migrations/20261207000000_daily_chat_quota.sql):

- Table `daily_chat_usage (day, subject, count)`, where `subject` is `user:<uuid>` or `global`.
- Function `consume_chat_quota(user_id, user_limit, global_limit)` returning
  `{ "allowed": true, "remaining": N }` or `{ "allowed": false, "reason": "user" | "global" }`.

### Atomicity

The function increments with `INSERT … ON CONFLICT DO UPDATE … WHERE count < limit`, so concurrent requests can never
push a counter past its limit. If the user's counter was incremented but the global cap is reached, the user's
increment is reverted in the same transaction, so a refused request does not cost the user anything.

### Access control

- Row Level Security is **enabled with no policies**: browser roles (`anon`, `authenticated`) can neither read nor
  write the table, even with the public publishable key.
- `EXECUTE` on the function is revoked from `public`, `anon`, and `authenticated` and granted only to
  `service_role`: only the backend, holding the secret key, can count usage.
- The schema is public in this repository on purpose. Knowing the table and function names gives no access; the
  protection comes from these grants, not from hiding the design.

### What the user sees

The API returns `X-Quota-Remaining` and the chat shows "N messages left today". When a limit is hit, the API
answers 429 with "You have reached today's limit of 50 messages. It resets at 00:00 UTC." (or the app-wide
equivalent).

## Local development without Supabase

Set `AUTH_DISABLED=true` in `src/backend/.env`. The API then treats every request as a fixed development user and
uses in-memory quotas (same limits, reset on restart). Never set it in production; `/api/health` reports
`"auth": "disabled"` so it is easy to spot.

The frontend's `/chat` route still requires a Supabase session, so the UI needs a Supabase project either way;
`AUTH_DISABLED` is mainly for exercising the API with curl or tests.
