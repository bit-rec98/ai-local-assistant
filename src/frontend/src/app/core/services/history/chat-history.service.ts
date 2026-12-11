import { Injectable, inject, signal } from '@angular/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AuthService } from '../auth/auth.service';
import type { ChatMessage, ChatRole } from '../chat/chat.service';

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

/** Generated titles are kept short for the sidebar. */
const MAX_TITLE_LENGTH = 60;
/** Titles the user types; matches the database check on conversations.title. */
export const MAX_CUSTOM_TITLE_LENGTH = 120;

/** A title from the first message: its first line, shortened on a word boundary. */
export function titleFrom(text: string): string {
  const line = text.trim().split('\n')[0]?.trim().replace(/\s+/g, ' ') || 'New chat';
  if (line.length <= MAX_TITLE_LENGTH) return line;
  const cut = line.slice(0, MAX_TITLE_LENGTH - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${lastSpace > 30 ? cut.slice(0, lastSpace) : cut}…`;
}

/** Database errors as messages for the user (the limit triggers already raise readable ones). */
function friendly(error: { message?: string; code?: string } | null, fallback: string): Error {
  if (error?.code === 'P0001' && error.message) return new Error(error.message);
  return new Error(fallback);
}

/**
 * Saved conversations, stored in Supabase and read/written directly by the browser with the user's
 * session. Row Level Security (see src/backend/supabase/migrations) limits each user to their own rows.
 */
@Injectable({ providedIn: 'root' })
export class ChatHistoryService {
  private readonly auth = inject(AuthService);

  /** The signed-in user's conversations, most recently active first. */
  readonly conversations = signal<ConversationSummary[]>([]);

  private get db(): SupabaseClient {
    const db = this.auth.db;
    if (!db) throw new Error('Chat history is not available: sign-in is not configured.');
    return db;
  }

  async refresh(): Promise<void> {
    const { data, error } = await this.db
      .from('conversations')
      .select('id, title, updated_at')
      .order('updated_at', { ascending: false })
      .limit(100);
    if (error) throw friendly(error, 'Could not load your conversations.');
    this.conversations.set(
      (data ?? []).map((c: { id: string; title: string; updated_at: string }) => ({
        id: c.id,
        title: c.title,
        updatedAt: c.updated_at,
      })),
    );
  }

  /** Messages of one conversation, oldest first; null if it does not exist (or is not the user's). */
  async load(conversationId: string): Promise<ChatMessage[] | null> {
    const { data: found, error: findError } = await this.db
      .from('conversations')
      .select('id')
      .eq('id', conversationId)
      .maybeSingle();
    if (findError) throw friendly(findError, 'Could not open this conversation.');
    if (!found) return null;

    const { data, error } = await this.db
      .from('messages')
      .select('role, content')
      .eq('conversation_id', conversationId)
      .order('id', { ascending: true });
    if (error) throw friendly(error, 'Could not open this conversation.');
    return (data ?? []) as ChatMessage[];
  }

  /** Creates a conversation titled after its first message and returns its id. */
  async create(firstMessage: string): Promise<string> {
    const { data, error } = await this.db
      .from('conversations')
      .insert({ title: titleFrom(firstMessage) })
      .select('id')
      .single();
    if (error || !data) throw friendly(error, 'Could not save this conversation.');
    return (data as { id: string }).id;
  }

  async append(conversationId: string, role: ChatRole, content: string): Promise<void> {
    const { error } = await this.db.from('messages').insert({ conversation_id: conversationId, role, content });
    if (error) throw friendly(error, 'Could not save this message.');
  }

  /** Renames a conversation; returns the title as saved (trimmed, whitespace collapsed). */
  async rename(conversationId: string, title: string): Promise<string> {
    const clean = title.trim().replace(/\s+/g, ' ');
    if (!clean) throw new Error('A title cannot be empty.');
    if (clean.length > MAX_CUSTOM_TITLE_LENGTH) {
      throw new Error(`Titles can be up to ${MAX_CUSTOM_TITLE_LENGTH} characters.`);
    }
    const { error } = await this.db.from('conversations').update({ title: clean }).eq('id', conversationId);
    if (error) throw friendly(error, 'Could not rename this conversation.');
    this.conversations.update((list) => list.map((c) => (c.id === conversationId ? { ...c, title: clean } : c)));
    return clean;
  }

  async remove(conversationId: string): Promise<void> {
    const { error } = await this.db.from('conversations').delete().eq('id', conversationId);
    if (error) throw friendly(error, 'Could not delete this conversation.');
    this.conversations.update((list) => list.filter((c) => c.id !== conversationId));
  }
}
