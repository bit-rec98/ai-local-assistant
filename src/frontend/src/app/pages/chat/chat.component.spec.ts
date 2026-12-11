import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { signal } from '@angular/core';
import { ChatComponent } from './chat.component';
import { ChatMessage, ChatService, SessionExpiredError } from '../../core/services/chat/chat.service';
import { ChatHistoryService, ConversationSummary } from '../../core/services/history/chat-history.service';

/** In-memory stand-in for the Supabase-backed history. */
class FakeHistory {
  readonly conversations = signal<ConversationSummary[]>([]);
  readonly saved = new Map<string, ChatMessage[]>();
  failCreate = false;
  private next = 1;

  refresh = vi.fn<() => Promise<void>>().mockName('refresh').mockResolvedValue(undefined);
  async create(_first: string): Promise<string> {
    if (this.failCreate) throw new Error('database is down');
    const id = `conv-${this.next++}`;
    this.saved.set(id, []);
    return id;
  }
  async append(id: string, role: 'user' | 'assistant', content: string): Promise<void> {
    this.saved.get(id)!.push({ role, content });
  }
  async load(id: string): Promise<ChatMessage[] | null> {
    return this.saved.get(id) ?? null;
  }
  async remove(id: string): Promise<void> {
    this.saved.delete(id);
  }
}

describe('ChatComponent', () => {
  let stream: Mock;
  let history: FakeHistory;

  beforeEach(async () => {
    stream = vi.fn().mockName('stream');
    history = new FakeHistory();
    await TestBed.configureTestingModule({
      imports: [ChatComponent],
      providers: [
        provideRouter([{ path: 'chat', component: ChatComponent }]),
        { provide: ChatService, useValue: { stream } },
        { provide: ChatHistoryService, useValue: history },
      ],
    }).compileComponents();
  });

  function create(): ChatComponent {
    const fixture = TestBed.createComponent(ChatComponent);
    fixture.detectChanges();
    return fixture.componentInstance;
  }

  const replyWith = (...deltas: string[]) =>
    stream.mockImplementation(async (_msgs: unknown, onDelta: (t: string) => void) => {
      deltas.forEach(onDelta);
      return { remaining: 7 };
    });

  it('appends streamed deltas to the assistant reply', async () => {
    replyWith('Hello', ' there');
    const component = create();
    component.draft = 'hi';
    await component.send();

    expect(component.messages()).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Hello there' },
    ]);
    expect(component.loading()).toBe(false);
    expect(component.remaining()).toBe(7);
  });

  it('saves a new chat as a conversation, question then answer', async () => {
    replyWith('Hello');
    const component = create();
    component.draft = 'hi';
    await component.send();

    expect(component.conversationId()).toBe('conv-1');
    expect(history.saved.get('conv-1')).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Hello' },
    ]);
    expect(history.refresh).toHaveBeenCalled();
  });

  it('keeps chatting and shows a notice when saving fails', async () => {
    replyWith('Hello');
    history.failCreate = true;
    const component = create();
    component.draft = 'hi';
    await component.send();

    expect(component.messages().length).toBe(2);
    expect(component.error()).toBeNull();
    expect(component.saveError()).toContain('database is down');
  });

  it('does not save an answer when the request fails', async () => {
    stream.mockRejectedValue(new Error('boom'));
    const component = create();
    component.draft = 'hi';
    await component.send();

    expect(component.error()).toBe('boom');
    expect(component.messages()).toEqual([{ role: 'user', content: 'hi' }]);
    expect(history.saved.get('conv-1')).toEqual([{ role: 'user', content: 'hi' }]);
  });

  it('does not show an error when the session expired (user is redirected to sign in)', async () => {
    stream.mockRejectedValue(new SessionExpiredError('expired'));
    const component = create();
    component.draft = 'hi';
    await component.send();

    expect(component.error()).toBeNull();
  });

  it('opens a saved conversation from the URL and continues it', async () => {
    history.saved.set('old', [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'answer' },
    ]);
    const component = create();
    await TestBed.inject(Router).navigate(['/chat'], { queryParams: { c: 'old' } });
    await new Promise((r) => setTimeout(r));

    expect(component.conversationId()).toBe('old');
    expect(component.messages().length).toBe(2);

    replyWith('more');
    component.draft = 'second';
    await component.send();
    expect(stream.mock.lastCall![0]).toEqual([
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'answer' },
      { role: 'user', content: 'second' },
    ]);
    expect(history.saved.get('old')!.length).toBe(4);
  });

  it('shows a message for a conversation that does not exist', async () => {
    const component = create();
    await TestBed.inject(Router).navigate(['/chat'], { queryParams: { c: 'missing' } });
    await new Promise((r) => setTimeout(r));

    expect(component.error()).toContain('not found');
    expect(component.conversationId()).toBeNull();
  });
});
