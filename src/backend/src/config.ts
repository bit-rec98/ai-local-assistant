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
      // SUPABASE_SERVICE_ROLE_KEY is the name Supabase's own docs use for the legacy key; accept both.
      supabaseSecretKey: (env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
      dailyUserLimit: Number(env.DAILY_USER_LIMIT) || 50,
      dailyGlobalLimit: Number(env.DAILY_GLOBAL_LIMIT) || 500,
    },
  };
}

/**
 * Problems with the auth settings, phrased for whoever configures the server. Empty when auth is ready
 * (or explicitly disabled). Only names variables and key types; never echoes secret values.
 */
export function authConfigIssues(auth: AppConfig['auth']): string[] {
  if (auth.disabled) return [];
  const issues: string[] = [];
  if (!auth.supabaseUrl) {
    issues.push('SUPABASE_URL is not set');
  } else if (!/^https?:\/\/[^/\s]+$/.test(auth.supabaseUrl)) {
    issues.push('SUPABASE_URL should look like https://<project-ref>.supabase.co (no path)');
  }
  const key = auth.supabaseSecretKey;
  if (!key) {
    issues.push('SUPABASE_SECRET_KEY is not set');
  } else if (key.startsWith('sb_publishable_')) {
    issues.push('SUPABASE_SECRET_KEY contains the publishable key; use the secret key (sb_secret_...)');
  } else if (key.startsWith('eyJ') && jwtRole(key) === 'anon') {
    issues.push('SUPABASE_SECRET_KEY contains the anon key; use the secret or service_role key');
  }
  return issues;
}

/** Reads the role claim of a legacy Supabase API key (a JWT), without verifying it. */
function jwtRole(token: string): string | undefined {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString());
    return typeof payload.role === 'string' ? payload.role : undefined;
  } catch {
    return undefined;
  }
}
