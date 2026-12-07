import type { ChatMessage } from './types.ts';

export const LIMITS = {
  maxMessages: 40,
  maxMessageChars: 8000,
  maxTotalChars: 32000,
} as const;

const ROLES = new Set(['user', 'assistant']);

function isChatMessage(m: unknown): m is ChatMessage {
  if (!m || typeof m !== 'object') return false;
  const { role, content } = m as Record<string, unknown>;
  return typeof role === 'string' && ROLES.has(role) && typeof content === 'string';
}

export type ValidationResult = { ok: true; messages: ChatMessage[] } | { ok: false; error: string };

/** Validates the request body's messages and returns a cleaned copy (extra fields dropped). */
export function validateMessages(input: unknown): ValidationResult {
  const fail = (error: string): ValidationResult => ({ ok: false, error });

  if (!Array.isArray(input) || input.length === 0) {
    return fail('"messages" must be a non-empty array');
  }
  if (input.length > LIMITS.maxMessages) {
    return fail(`Too many messages (max ${LIMITS.maxMessages})`);
  }

  const messages: ChatMessage[] = [];
  let total = 0;
  for (const m of input) {
    if (!isChatMessage(m)) {
      return fail('Each message needs a role ("user" or "assistant") and string content');
    }
    if (m.content.trim().length === 0) return fail('Messages cannot be empty');
    if (m.content.length > LIMITS.maxMessageChars) {
      return fail(`A message is too long (max ${LIMITS.maxMessageChars} characters)`);
    }
    total += m.content.length;
    messages.push({ role: m.role, content: m.content });
  }
  if (total > LIMITS.maxTotalChars) {
    return fail(`Conversation is too long (max ${LIMITS.maxTotalChars} characters); start a new chat`);
  }
  if (messages.at(-1)?.role !== 'user') {
    return fail('The last message must come from the user');
  }
  return { ok: true, messages };
}
