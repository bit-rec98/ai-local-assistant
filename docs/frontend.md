# Frontend

An Angular 18 single-page app (`src/frontend`) built with standalone components, signals and the new control flow
(`@if`, `@for`). It is a static site: Netlify (or Vercel) serves the build output, and all dynamic work happens in
the browser, the API, or Supabase.

## Structure

```
src/app/
├── app.routes.ts              Routes (lazy-loaded pages) and guards
├── core/services/
│   ├── auth/auth.service.ts   Supabase client, session signal, sign-in/up/out, password reset
│   ├── auth/auth.guard.ts     authGuard (/chat) and guestGuard (/login, /register)
│   ├── chat/chat.service.ts   Streaming client for POST /api/chat
│   └── history/               Saved conversations (Supabase tables, read and written by the browser)
├── pages/
│   ├── chat/                  Chat UI, history sidebar, Markdown rendering
│   ├── login/ register/       Email + Google sign-in, account creation
│   ├── reset-password/        New password after the reset email
│   └── home/ about/ contact/  Static pages; their links live in core/site-links.ts
└── layout/components/         Header (navigation, account) and footer
```

Every page is lazy-loaded, so the chat code is only downloaded when the user opens the chat.

## Pages

| Route | Access | Purpose |
| --- | --- | --- |
| `/` | Public | Introduction; buttons to create an account or sign in, or to continue chatting |
| `/chat` | Signed in | A new chat; `/chat?c=<id>` opens a saved conversation |
| `/login` | Signed out | Email + password, "Continue with Google", "Forgot password?" |
| `/register` | Signed out | Account creation with password confirmation (min. 8 characters) |
| `/reset-password` | Via email link | Choose a new password |
| `/about` | Public | What the project does, how it is built, links to these docs |
| `/contact` | Public | Contact links and where to report bugs |

## Chat and streaming

`ChatService.stream(messages, onDelta, signal)` uses `fetch` instead of Angular's `HttpClient`, because it needs to
read the response body incrementally:

1. Get a fresh access token from `AuthService`; send the whole conversation with `Authorization: Bearer`.
2. Read `response.body` with a `ReadableStream` reader and `TextDecoder`, splitting on blank lines (SSE event
   boundaries; one network chunk can hold part of an event or several events).
3. Call `onDelta(text)` for each `data: {"delta": ...}`, throw on `event: error`, stop at `data: [DONE]`.
4. Return the `X-Quota-Remaining` value so the page can show "N messages left today".

`ChatComponent` keeps the conversation in a `signal<ChatMessage[]>`. It appends an empty assistant message, then
replaces it with each update (immutable updates keep change detection simple). It auto-scrolls as text arrives.

UX details:

- **Enter** sends, **Shift+Enter** adds a new line; **Stop** aborts the request through an `AbortController`;
  **New chat** clears the conversation.
- A blinking cursor marks the message being written.
- An empty assistant bubble is removed if the request fails or is cancelled.
- Server messages (quota reached, model busy, server waking up) are shown as-is, because the API writes them for
  end users.
- Your own messages are shown as plain text. Assistant answers are rendered as Markdown (see below).

## Saved conversations

Conversations are stored in two Supabase tables, `conversations` and `messages`
([migration](../src/backend/supabase/migrations/20261211000000_chat_history.sql)). Unlike quotas, the browser reads
and writes them **directly** with the user's own session (`ChatHistoryService`): the backend is not involved, and the
database decides what each user may touch.

- **Saving**: the first message creates the conversation, titled after that message, and the URL changes to
  `/chat?c=<id>` without reloading the page. The question is saved while the answer streams; the answer is saved
  when it finishes. A stopped answer keeps its visible part; a failed one is not saved.
- **Failures don't block chatting**: if saving fails, a notice says so and the conversation continues.
- **Renaming**: the ✎ button edits a title in place; Enter or leaving the field saves, Escape cancels. Titles are
  trimmed and limited to 120 characters, the same limit the database enforces.
- **Reopening**: the sidebar lists the 100 most recent conversations. Switching conversations ignores late
  responses for the previous one. A deleted or foreign id shows "not found".
- **Long conversations**: `ChatService` sends only the most recent messages that fit the API limits (40 messages,
  32,000 characters), so a saved conversation can be continued after it outgrows them.

See [security](security.md) for the access rules and how they are tested.

## Markdown answers

Assistant answers are rendered as Markdown by a pure `markdown` pipe (`pages/chat/markdown.pipe.ts`):

1. **`marked`** converts GitHub-flavored Markdown to HTML: headings, lists, tables, quotes, inline code, and line
   breaks as typed.
2. **Code blocks** get syntax highlighting from **highlight.js** (core build with 10 common languages: bash, CSS,
   Java, JavaScript, JSON, Python, SQL, TypeScript, HTML/XML, YAML), a language label and a **Copy** button.
3. **DOMPurify** sanitizes the result with an allow-list of formatting tags. Model output is treated as untrusted:
   scripts, event handlers, styles, forms, iframes, SVG and **images** are removed (an image URL would let a crafted
   prompt make the browser load third-party resources such as tracking pixels), and `javascript:` links are
   dropped. Links open in a new tab with `rel="noopener noreferrer nofollow"`.

Because the pipe is pure, only the message that is currently streaming is re-rendered on each update. Copy buttons
are plain HTML, so the chat handles their clicks with one delegated listener. The libraries are only in the
lazy-loaded chat bundle. Ten tests in `markdown.spec.ts` cover formatting and the injection attempts above.

## Authentication in the UI

See [Authentication and quotas](authentication.md) for the flows. UI-specific points:

- The header shows "Sign in / Create account" or the user's email and "Sign out", driven by the `user` signal.
- The Supabase client is created outside Angular's zone and uses `processLock`. This avoids a known conflict
  between zone.js and the browser `LockManager` that supabase-js uses by default.
- Supabase error messages are mapped to friendlier text (wrong password, unconfirmed email, rate limited, provider
  not enabled).
- If the build has no Supabase settings, the auth pages say sign-in is not configured instead of failing.

## Build-time configuration

Angular apps are static, so configuration is baked in at build time. `scripts/set-env.ts` runs before
`ng serve`/`ng build` and generates the environment file from variables (Netlify settings, or `src/frontend/.env`
locally):

| Variable | Purpose |
| --- | --- |
| `API_URL` | Backend base URL |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Public client key (legacy name `SUPABASE_ANON_KEY` also accepted) |

The generated files (`environment.development.ts`, `environment.prod.ts`) are git-ignored and swapped in through
`fileReplacements` in `angular.json`. The script **refuses to build** if it detects a Supabase secret key
(`sb_secret_…` or a `service_role` key), because anything in the bundle is public.

## Tests

Jasmine + Karma (`npx ng test --watch=false`):

- `AppComponent`: renders with navigation.
- `ChatComponent` with an in-memory history: saving question and answer, save failures, reopening and continuing
  a conversation, unknown ids.
- `contextWindow` (message and character limits), `titleFrom`, `ChatHistoryService.rename` (validation, failed
  saves), and the sidebar (titles shown as text, actions, in-place renaming).
- `renderMarkdown`: formatting, highlighting, link attributes, and stripping of 10 injection payloads
  (scripts, handlers, images, `javascript:` links, iframes, styles, forms, SVG).
- `ChatComponent`: streamed deltas build the reply; errors drop the empty bubble; the quota counter updates; an
  expired session shows no error, because the user is being redirected.
- Guards: signed-out users are redirected with a return URL; signed-in users pass; guests-only pages redirect.
  These tests caught an `inject()`-after-`await` bug before it shipped.
