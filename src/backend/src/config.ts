import type { AppConfig } from './types.ts';

interface ProviderPreset {
  baseUrl: string;
  model: string;
  fallbackModels: string[];
}

// OpenAI-compatible providers. Switch with LLM_PROVIDER; override with LLM_BASE_URL / LLM_MODEL.
export const PROVIDERS: Record<string, ProviderPreset> = {
  gemini: {
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-3.5-flash',
    fallbackModels: ['gemini-3.5-flash-lite'],
  },
  groq: {
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-120b',
    fallbackModels: ['openai/gpt-oss-20b'],
  },
};

const splitList = (value: string): string[] =>
  value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const provider = (env.LLM_PROVIDER || 'gemini').toLowerCase();
  const preset = PROVIDERS[provider];
  const baseUrl = env.LLM_BASE_URL || preset?.baseUrl;
  if (!baseUrl) {
    throw new Error(
      `Unknown LLM_PROVIDER "${provider}". Use one of: ${Object.keys(PROVIDERS).join(', ')}, or set LLM_BASE_URL.`,
    );
  }

  return {
    port: Number(env.PORT) || 3000,
    provider,
    apiKey: env.LLM_API_KEY || '',
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model: env.LLM_MODEL || preset?.model || '',
    // Comma-separated; set LLM_FALLBACK_MODELS="" (empty) to disable fallback.
    fallbackModels: splitList(env.LLM_FALLBACK_MODELS ?? preset?.fallbackModels.join(',') ?? ''),
    systemPrompt:
      env.SYSTEM_PROMPT ||
      'You are a helpful, concise AI assistant. Answer in the same language the user writes in.',
    // e.g. "https://my-app.vercel.app,http://localhost:4200"
    allowedOrigins: splitList(env.ALLOWED_ORIGINS || 'http://localhost:4200'),
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE) || 20,
    auth: {
      disabled: env.AUTH_DISABLED === 'true',
      supabaseUrl: (env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
      supabaseSecretKey: (env.SUPABASE_SECRET_KEY || '').trim(),
      dailyUserLimit: Number(env.DAILY_USER_LIMIT) || 50,
      dailyGlobalLimit: Number(env.DAILY_GLOBAL_LIMIT) || 500,
    },
  };
}
