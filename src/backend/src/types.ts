export type ChatRole = 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface AppConfig {
  port: number;
  provider: string;
  apiKey: string;
  baseUrl: string;
  model: string;
  fallbackModels: string[];
  systemPrompt: string;
  allowedOrigins: string[];
  rateLimitPerMinute: number;
  auth: AuthConfig;
}

export interface AuthConfig {
  /** Explicit opt-out for local development only. Auth is otherwise always enforced. */
  disabled: boolean;
  /** e.g. https://abcd.supabase.co */
  supabaseUrl: string;
  /** Supabase secret key (sb_secret_...) or legacy service_role key. Server-side only. */
  supabaseSecretKey: string;
  dailyUserLimit: number;
  dailyGlobalLimit: number;
}

/** The signed-in user, taken from a verified access token. */
export interface AuthUser {
  id: string;
  email?: string;
}

export type QuotaResult =
  | { allowed: true; remaining: number }
  | { allowed: false; reason: 'user' | 'global' };

export interface QuotaStore {
  /** Atomically counts one chat request for today (UTC) if the user and global limits allow it. */
  consume(userId: string): Promise<QuotaResult>;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Error raised when the LLM provider answers with a non-2xx status. */
export interface ProviderError extends Error {
  status?: number;
  detail?: string;
}
