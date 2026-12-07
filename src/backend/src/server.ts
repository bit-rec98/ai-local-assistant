import { loadConfig } from './config.ts';
import { createApp } from './app.ts';
import { createOriginMatcher } from './origins.ts';

const config = loadConfig();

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
  for (const bad of origins.invalid) {
    console.warn(`[startup] Ignoring invalid ALLOWED_ORIGINS entry: ${JSON.stringify(bad)}`);
  }
});
