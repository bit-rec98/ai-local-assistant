import { Injectable, inject } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../auth/auth.service';

export type ChatRole = 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

/** Must match the API's request limits (src/backend/src/validation.ts). */
export const CONTEXT_LIMITS = { maxMessages: 40, maxChars: 32000 } as const;

/**
 * The most recent messages that fit the API's limits. Long saved conversations can be continued:
 * older messages are left out of the context sent to the model (they stay in the history).
 */
export function contextWindow(messages: ChatMessage[], limits = CONTEXT_LIMITS): ChatMessage[] {
  const window: ChatMessage[] = [];
  let chars = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!;
    if (window.length >= limits.maxMessages || chars + message.content.length > limits.maxChars) break;
    window.unshift(message);
    chars += message.content.length;
  }
  return window;
}

export interface StreamResult {
  /** Messages left today for this user, if the server reported it. */
  remaining: number | null;
}

/** The API rejected the session; the user has been sent to the sign-in page. */
export class SessionExpiredError extends Error {}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly endpoint = `${environment.apiUrl}/api/chat`;
  private readonly auth = inject(AuthService);

  /**
   * Sends the conversation to the backend and calls onDelta for each streamed chunk.
   * Resolves when the stream finishes; rejects with a user-facing message on failure.
   */
  async stream(
    messages: ChatMessage[],
    onDelta: (text: string) => void,
    signal?: AbortSignal,
  ): Promise<StreamResult> {
    const token = await this.auth.accessToken();
    if (!token) {
      await this.auth.handleExpiredSession();
      throw new SessionExpiredError('Please sign in to chat.');
    }

    let res: Response;
    try {
      res = await fetch(this.endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ messages: contextWindow(messages) }),
        signal,
      });
    } catch (err) {
      if (signal?.aborted) throw err;
      throw new Error('Could not reach the server. It may be waking up; try again in a few seconds.');
    }

    if (res.status === 401) {
      await this.auth.handleExpiredSession();
      throw new SessionExpiredError('Your session has expired. Please sign in again.');
    }
    if (!res.ok || !res.body) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error ?? `Request failed (${res.status})`);
    }

    const remainingHeader = res.headers.get('X-Quota-Remaining');
    const result: StreamResult = { remaining: remainingHeader === null ? null : Number(remainingHeader) };

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const event = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);

        const isError = event.split('\n').some((l) => l.startsWith('event: error'));
        const dataLine = event.split('\n').find((l) => l.startsWith('data: '));
        if (!dataLine) continue;
        const data = dataLine.slice(6);
        if (data === '[DONE]') return result;

        const parsed = JSON.parse(data);
        if (isError) throw new Error(parsed.error ?? 'The AI provider returned an error.');
        if (parsed.delta) onDelta(parsed.delta);
      }
    }
    return result;
  }
}
