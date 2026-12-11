import { Component, DestroyRef, ElementRef, OnDestroy, ViewChild, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MarkdownPipe } from './markdown.pipe';
import { ChatSidebarComponent, type RenameRequest } from './chat-sidebar.component';
import { ChatMessage, ChatService, SessionExpiredError } from '../../core/services/chat/chat.service';
import { ChatHistoryService } from '../../core/services/history/chat-history.service';

/** Query parameter holding the open conversation: /chat?c=<id>. */
const CONVERSATION_PARAM = 'c';

@Component({
    selector: 'app-chat',
    imports: [FormsModule, MarkdownPipe, ChatSidebarComponent],
    templateUrl: './chat.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './chat.component.scss'
})
export class ChatComponent implements OnDestroy {
  @ViewChild('scroller') private scroller?: ElementRef<HTMLElement>;

  private readonly chat = inject(ChatService);
  protected readonly history = inject(ChatHistoryService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly messages = signal<ChatMessage[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Saving problems are shown separately: the chat itself keeps working. */
  readonly saveError = signal<string | null>(null);
  readonly loadingConversation = signal(false);
  /** Messages left today, as reported by the server. */
  readonly remaining = signal<number | null>(null);
  /** The open saved conversation, or null for a new chat that has not been saved yet. */
  readonly conversationId = signal<string | null>(null);
  draft = '';

  private abort?: AbortController;
  /** Increases on every conversation switch, so late responses for an old one are ignored. */
  private loadToken = 0;

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((params) => {
      const id = params.get(CONVERSATION_PARAM);
      // The URL was updated by this component after saving a new chat: nothing to load.
      if (id === this.conversationId()) return;
      void this.open(id);
    });
    this.history.refresh().catch((err: Error) => this.saveError.set(err.message));
  }

  async send(): Promise<void> {
    const text = this.draft.trim();
    if (!text || this.loading()) return;

    this.error.set(null);
    this.saveError.set(null);
    this.draft = '';
    const context: ChatMessage[] = [...this.messages(), { role: 'user', content: text }];
    this.messages.set([...context, { role: 'assistant', content: '' }]);
    this.loading.set(true);
    this.scrollToBottom();

    // Save the question while the answer streams; the answer is saved after it, keeping the order.
    const saved = this.saveUserMessage(text);

    this.abort = new AbortController();
    let completed = false;
    try {
      const { remaining } = await this.chat.stream(
        context,
        (delta) => {
          this.messages.update((msgs) => {
            const last = msgs[msgs.length - 1]!;
            return [...msgs.slice(0, -1), { ...last, content: last.content + delta }];
          });
          this.scrollToBottom();
        },
        this.abort.signal,
      );
      if (remaining !== null) this.remaining.set(remaining);
      completed = true;
    } catch (err) {
      // On an expired session the user is already being sent to the sign-in page.
      if (!this.abort.signal.aborted && !(err instanceof SessionExpiredError)) {
        this.error.set(err instanceof Error ? err.message : 'Something went wrong.');
      }
    } finally {
      const answer = this.messages().at(-1);
      // Drop an empty assistant bubble left by a failed or cancelled request.
      this.messages.update((msgs) => {
        const last = msgs[msgs.length - 1];
        return last?.role === 'assistant' && !last.content ? msgs.slice(0, -1) : msgs;
      });
      this.loading.set(false);

      // Keep complete answers, and the visible part of a stopped one.
      const conversationId = await saved;
      const keep = completed || this.abort.signal.aborted;
      if (conversationId && keep && answer?.role === 'assistant' && answer.content) {
        await this.history
          .append(conversationId, 'assistant', answer.content)
          .catch((err: Error) => this.saveError.set(err.message));
      }
      this.history.refresh().catch(() => undefined);
    }
  }

  stop(): void {
    this.abort?.abort();
  }

  /** Starts a new, unsaved chat. */
  newChat(): void {
    this.stop();
    void this.router.navigate(['/chat']);
  }

  /** Opens a saved conversation. */
  select(id: string): void {
    if (id === this.conversationId()) return;
    this.stop();
    void this.router.navigate(['/chat'], { queryParams: { [CONVERSATION_PARAM]: id } });
  }

  async rename({ id, title }: RenameRequest): Promise<void> {
    try {
      await this.history.rename(id, title);
    } catch (err) {
      this.saveError.set((err as Error).message);
    }
  }

  async remove(id: string): Promise<void> {
    const title = this.history.conversations().find((c) => c.id === id)?.title ?? 'this conversation';
    if (!confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      await this.history.remove(id);
      if (id === this.conversationId()) this.newChat();
    } catch (err) {
      this.saveError.set((err as Error).message);
    }
  }

  /** Copy buttons inside rendered code blocks (event delegation: they are plain HTML). */
  async onMessagesClick(event: MouseEvent): Promise<void> {
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('button.copy-code');
    const code = button?.closest('.code-block')?.querySelector('code');
    if (!button || !code) return;
    try {
      await navigator.clipboard.writeText(code.textContent ?? '');
      button.textContent = 'Copied!';
    } catch {
      button.textContent = 'Copy failed';
    }
    setTimeout(() => (button.textContent = 'Copy'), 1500);
  }

  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.send();
    }
  }

  ngOnDestroy(): void {
    this.stop();
  }

  /** Shows a saved conversation, or an empty new chat when id is null. */
  private async open(id: string | null): Promise<void> {
    const token = ++this.loadToken;
    this.conversationId.set(id);
    this.messages.set([]);
    this.error.set(null);
    this.saveError.set(null);
    if (!id) return;

    this.loadingConversation.set(true);
    try {
      const messages = await this.history.load(id);
      if (token !== this.loadToken) return; // the user already switched to another conversation
      if (messages === null) {
        this.error.set('That conversation was not found. It may have been deleted.');
        this.conversationId.set(null);
        void this.router.navigate(['/chat'], { replaceUrl: true });
        return;
      }
      this.messages.set(messages);
      this.scrollToBottom();
    } catch (err) {
      if (token === this.loadToken) this.error.set((err as Error).message);
    } finally {
      if (token === this.loadToken) this.loadingConversation.set(false);
    }
  }

  /**
   * Saves the user's message, creating the conversation first for a new chat. Returns the
   * conversation id, or null if saving failed (the chat goes on; a notice is shown).
   */
  private async saveUserMessage(text: string): Promise<string | null> {
    try {
      let id = this.conversationId();
      if (!id) {
        id = await this.history.create(text);
        this.conversationId.set(id);
        // Same route, so this component (and the streaming answer) stays as it is.
        void this.router.navigate(['/chat'], { queryParams: { [CONVERSATION_PARAM]: id }, replaceUrl: true });
      }
      await this.history.append(id, 'user', text);
      return id;
    } catch (err) {
      this.saveError.set(`Not saved: ${(err as Error).message}`);
      return null;
    }
  }

  private scrollToBottom(): void {
    queueMicrotask(() => {
      const el = this.scroller?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
}
