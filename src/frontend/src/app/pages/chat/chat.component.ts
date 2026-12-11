import { Component, ElementRef, OnDestroy, ViewChild, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MarkdownPipe } from './markdown.pipe';
import { ChatMessage, ChatService, SessionExpiredError } from '../../core/services/chat/chat.service';

@Component({
  selector: 'app-chat',
  standalone: true,
  imports: [FormsModule, MarkdownPipe],
  templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss',
})
export class ChatComponent implements OnDestroy {
  @ViewChild('scroller') private scroller?: ElementRef<HTMLElement>;

  readonly messages = signal<ChatMessage[]>([]);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  /** Messages left today, as reported by the server. */
  readonly remaining = signal<number | null>(null);
  draft = '';

  private abort?: AbortController;

  constructor(private readonly chat: ChatService) {}

  async send(): Promise<void> {
    const text = this.draft.trim();
    if (!text || this.loading()) return;

    this.error.set(null);
    this.draft = '';
    const history: ChatMessage[] = [...this.messages(), { role: 'user', content: text }];
    this.messages.set([...history, { role: 'assistant', content: '' }]);
    this.loading.set(true);
    this.scrollToBottom();

    this.abort = new AbortController();
    try {
      const { remaining } = await this.chat.stream(
        history,
        (delta) => {
          this.messages.update((msgs) => {
            const last = msgs[msgs.length - 1];
            return [...msgs.slice(0, -1), { ...last, content: last.content + delta }];
          });
          this.scrollToBottom();
        },
        this.abort.signal,
      );
      if (remaining !== null) this.remaining.set(remaining);
    } catch (err) {
      // On an expired session the user is already being sent to the sign-in page.
      if (!this.abort.signal.aborted && !(err instanceof SessionExpiredError)) {
        this.error.set(err instanceof Error ? err.message : 'Something went wrong.');
      }
    } finally {
      // Drop an empty assistant bubble left by a failed or cancelled request.
      this.messages.update((msgs) => {
        const last = msgs[msgs.length - 1];
        return last?.role === 'assistant' && !last.content ? msgs.slice(0, -1) : msgs;
      });
      this.loading.set(false);
    }
  }

  stop(): void {
    this.abort?.abort();
  }

  clear(): void {
    this.stop();
    this.messages.set([]);
    this.error.set(null);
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

  private scrollToBottom(): void {
    queueMicrotask(() => {
      const el = this.scroller?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }
}
