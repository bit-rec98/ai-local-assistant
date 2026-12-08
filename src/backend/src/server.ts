import { authConfigIssues, loadConfig } from './config.ts';
import { authReady, createApp } from './app.ts';
import { createOriginMatcher } from './origins.ts';

const config = loadConfig();

if (config.auth.disabled) {
  console.warn('[startup] AUTH_DISABLED=true: /api/chat is open to anyone. Use this only for local development.');
} else if (!authReady(config)) {
  for (const issue of authConfigIssues(config.auth)) console.warn(`[startup] Auth not configured: ${issue}`);
  console.warn('[startup] /api/chat will answer 503 until this is fixed (then redeploy).');
} else {
  console.log(
    `[startup] Auth: Supabase (${config.auth.supabaseUrl}); daily limits ${config.auth.dailyUserLimit}/user, ${config.auth.dailyGlobalLimit} total`,
  );
}

if (!config.apiKey) {
  console.warn('[startup] LLM_API_KEY is not set: /api/chat will answer 503.');
}

createApp(config).listen(config.port, () => {
  console.log(`[startup] API listening on port ${config.port} (provider: ${config.provider}, model: ${config.model})`);
  if (config.fallbackModels.length) {
    console.log(`[startup] Fallback models: ${config.fallbackModels.join(', ')}`);
  }
  const origins = createOriginMatcher(config.allowedOrigins);
  console.log(`[startup] Allowed origins: ${origins.entries.join(', ') || '(none)'}`);
  for (const broad of origins.overlyBroad) {
    console.warn(
      `[startup] WARNING: ALLOWED_ORIGINS entry ${broad} allows every site on that shared domain. ` +
        'Use your own site name, e.g. https://*--my-site.netlify.app for Netlify previews.',
    );
  }
  for (const bad of origins.invalid) {
    console.warn(`[startup] Ignoring invalid ALLOWED_ORIGINS entry: ${JSON.stringify(bad)}`);
  }
});
