# Frontend

The Angular 18 app of [AI Assistant](../../README.md): chat with streaming Markdown answers, saved conversations, and
Supabase sign-in (email or Google). Standalone components, signals, and lazy-loaded pages.

## Run

```bash
cp .env.example .env   # API_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY
npm install
npm start              # http://localhost:4200, expects the backend on API_URL
```

`npm start` and `npm run build` first generate `src/environments/environment*.ts` from the environment variables or
`.env` (see `scripts/set-env.ts`). Those generated files are git-ignored. The script refuses a Supabase secret key,
because everything in the frontend bundle is public.

## Scripts

| Command | What it does |
| --- | --- |
| `npm start` | Generate the dev environment and run `ng serve` |
| `npm run build` | Generate the production environment and build to `dist/frontend/browser` |
| `npm run test:ci` | Unit tests once in headless Chrome, as CI runs them |
| `npx ng test` | Unit tests in watch mode (set `CHROME_BIN` if Chrome is not found) |

## Where things are

| Path | Contents |
| --- | --- |
| `src/app/core/services/` | `AuthService` and guards, `ChatService` (streaming), `ChatHistoryService` |
| `src/app/core/site-links.ts` | Links on the About and Contact pages and in the footer |
| `src/app/pages/chat/` | Chat page, history sidebar, Markdown rendering and sanitizing |
| `src/app/pages/` | Other pages: home, about, contact, login, register, reset-password |
| `src/app/layout/` | Header and footer |

More detail: [docs/frontend.md](../../docs/frontend.md). Deployment to Netlify:
[docs/deployment.md](../../docs/deployment.md).
