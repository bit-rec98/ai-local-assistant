import type { AppConfig, ChatMessage, FetchLike, ProviderError } from './types.ts';

interface StreamOptions {
  config: AppConfig;
  messages: ChatMessage[];
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}

/**
 * Streams a chat completion from an OpenAI-compatible API (Gemini, Groq, ...).
 * Yields text deltas as they arrive.
 */
export async function* streamChatCompletion({
  config,
  messages,
  signal,
  fetchImpl = fetch,
}: StreamOptions): AsyncGenerator<string> {
  const res = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify({
      model: config.model,
      stream: true,
      messages: [{ role: 'system', content: config.systemPrompt }, ...messages],
    }),
    signal,
  });

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => '');
    const err: ProviderError = new Error(`${config.provider} request failed with status ${res.status}`);
    err.status = res.status;
    err.detail = detail.slice(0, 500);
    throw err;
  }

  const decoder = new TextDecoder();
  let buffer = '';
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    let newline: number;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const delta: unknown = JSON.parse(data).choices?.[0]?.delta?.content;
        if (typeof delta === 'string' && delta) yield delta;
      } catch {
        // Ignore malformed keep-alive lines.
      }
    }
  }
}

// Errors worth retrying or falling back on: overloaded, rate limited, transient server errors.
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    });
  });

interface FallbackOptions extends StreamOptions {
  retryDelayMs?: number;
  log?: Pick<Console, 'warn'>;
}

/**
 * Tries config.model, then each of config.fallbackModels. Each model gets one retry on a
 * transient error. Fallback only happens before any text has been streamed to the client.
 */
export async function* streamWithFallback({
  config,
  messages,
  signal,
  fetchImpl = fetch,
  retryDelayMs = 800,
  log = console,
}: FallbackOptions): AsyncGenerator<string> {
  const models = [config.model, ...config.fallbackModels];
  let lastError: unknown;

  for (const model of models) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      let yielded = false;
      try {
        for await (const delta of streamChatCompletion({
          config: { ...config, model },
          messages,
          signal,
          fetchImpl,
        })) {
          yielded = true;
          yield delta;
        }
        return;
      } catch (err) {
        const status = (err as ProviderError).status;
        if (yielded || signal?.aborted || status === undefined || !RETRYABLE.has(status)) throw err;
        lastError = err;
        log.warn(`[llm] ${model} failed with ${status} (attempt ${attempt})`);
        // 429 usually means the model's quota is used up: skip straight to the next model.
        if (status === 429) break;
        if (attempt === 1) await sleep(retryDelayMs, signal);
      }
    }
  }
  throw lastError;
}
