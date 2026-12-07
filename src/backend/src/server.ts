import { loadConfig } from './config.ts';
import { createApp } from './app.ts';

const config = loadConfig();

if (!config.apiKey) {
  console.warn('[startup] LLM_API_KEY is not set: /api/chat will answer 503.');
}

createApp(config).listen(config.port, () => {
  console.log(`[startup] API listening on port ${config.port} (provider: ${config.provider}, model: ${config.model})`);
  if (config.fallbackModels.length) {
    console.log(`[startup] Fallback models: ${config.fallbackModels.join(', ')}`);
  }
  console.log(`[startup] Allowed origins: ${config.allowedOrigins.join(', ')}`);
});
