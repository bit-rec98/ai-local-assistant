import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  input,
  output,
  signal,
  viewChild,
  ChangeDetectionStrategy
} from '@angular/core';
import {
  MAX_CUSTOM_TITLE_LENGTH,
  type ConversationSummary,
} from '../../core/services/history/chat-history.service';

export interface RenameRequest {
  id: string;
  title: string;
}

/** List of saved conversations. Purely presentational: the chat page handles every action. */
@Component({
  selector: 'app-chat-sidebar',
  template: `
    <nav class="sidebar" aria-label="Saved conversations">
      <button type="button" class="new-chat" (click)="newChat.emit()">
        + New chat
      </button>
      @if (conversations().length === 0) {
        <p class="none">Your conversations will be saved here.</p>
      }
      <ul>
        @for (c of conversations(); track c.id) {
          <li [class.active]="c.id === activeId()">
            @if (editingId() === c.id) {
              <input
                #titleInput
                class="title-input"
                [value]="c.title"
                [attr.maxlength]="maxTitle"
                aria-label="Conversation title"
                (keydown.enter)="commit(c, titleInput.value)"
                (keydown.escape)="cancel()"
                (blur)="commit(c, titleInput.value)"
              />
            } @else {
              <button
                type="button"
                class="open"
                [attr.aria-current]="c.id === activeId() ? 'page' : null"
                [title]="c.title"
                (click)="open.emit(c.id)"
              >
                {{ c.title }}
              </button>
              <button
                type="button"
                class="rename"
                [attr.aria-label]="'Rename ' + c.title"
                title="Rename"
                (click)="edit(c.id)"
              >
                ✎
              </button>
              <button
                type="button"
                class="delete"
                [attr.aria-label]="'Delete ' + c.title"
                (click)="remove.emit(c.id)"
              >
                ×
              </button>
            }
          </li>
        }
      </ul>
    </nav>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: `
    .sidebar {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      height: 100%;
      overflow-y: auto;
    }
    .new-chat {
      padding: 0.5rem 0.75rem;
      border: 1px solid #c6d8fb;
      border-radius: 6px;
      background: #e8f0fe;
      color: #1a4fa0;
      cursor: pointer;
      text-align: left;
    }
    .none {
      font-size: 0.85rem;
      color: #888;
      padding: 0 0.25rem;
    }
    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: flex;
      align-items: center;
      border-radius: 6px;
      &:hover,
      &.active {
        background: #eef1f5;
      }
      &.active .open {
        font-weight: 600;
      }
    }
    .open {
      flex: 1;
      min-width: 0;
      padding: 0.45rem 0.5rem;
      border: none;
      background: none;
      color: #333;
      text-align: left;
      cursor: pointer;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      font-size: 0.9rem;
    }
    .title-input {
      flex: 1;
      min-width: 0;
      margin: 0.15rem;
      padding: 0.3rem 0.4rem;
      border: 1px solid #1a73e8;
      border-radius: 4px;
      font-size: 0.9rem;
    }
    .rename,
    .delete {
      flex: none;
      width: 1.8rem;
      border: none;
      background: none;
      color: #999;
      cursor: pointer;
      font-size: 1.1rem;
      opacity: 0;
    }
    .rename {
      font-size: 0.95rem;
    }
    li:hover :is(.rename, .delete),
    li.active :is(.rename, .delete),
    :is(.rename, .delete):focus-visible {
      opacity: 1;
    }
    .rename:hover {
      color: #1a73e8;
    }
    .delete:hover {
      color: #b00020;
    }
    @media (hover: none) {
      .rename,
      .delete {
        opacity: 1;
      }
    }
  `,
})
export class ChatSidebarComponent {
  readonly conversations = input.required<ConversationSummary[]>();
  readonly activeId = input<string | null>(null);
  readonly open = output<string>();
  readonly remove = output<string>();
  readonly newChat = output<void>();
  readonly rename = output<RenameRequest>();

  protected readonly maxTitle = MAX_CUSTOM_TITLE_LENGTH;
  /** The conversation whose title is being edited. */
  protected readonly editingId = signal<string | null>(null);
  private readonly titleInput =
    viewChild<ElementRef<HTMLInputElement>>('titleInput');
  private readonly injector = inject(Injector);

  protected edit(id: string): void {
    this.editingId.set(id);
    afterNextRender(
      () => {
        const el = this.titleInput()?.nativeElement;
        el?.focus();
        el?.select();
      },
      { injector: this.injector },
    );
  }

  /** Enter or leaving the field saves; an unchanged or empty title just closes the editor. */
  protected commit(conversation: ConversationSummary, value: string): void {
    if (this.editingId() !== conversation.id) return; // already handled (Enter, then blur)
    this.editingId.set(null);
    const title = value.trim();
    if (title && title !== conversation.title)
      this.rename.emit({ id: conversation.id, title });
  }

  protected cancel(): void {
    this.editingId.set(null);
  }
}
