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
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Error raised when the LLM provider answers with a non-2xx status. */
export interface ProviderError extends Error {
  status?: number;
  detail?: string;
}
