import { Component, input, output } from '@angular/core';
import type { ConversationSummary } from '../../core/services/history/chat-history.service';

/** List of saved conversations. Purely presentational: the chat page handles every action. */
@Component({
  selector: 'app-chat-sidebar',
  standalone: true,
  template: `
    <nav class="sidebar" aria-label="Saved conversations">
      <button type="button" class="new-chat" (click)="newChat.emit()">+ New chat</button>
      @if (conversations().length === 0) {
        <p class="none">Your conversations will be saved here.</p>
      }
      <ul>
        @for (c of conversations(); track c.id) {
          <li [class.active]="c.id === activeId()">
            <button
              type="button"
              class="open"
              [attr.aria-current]="c.id === activeId() ? 'page' : null"
              [title]="c.title"
              (click)="open.emit(c.id)"
            >
              {{ c.title }}
            </button>
            <button type="button" class="delete" [attr.aria-label]="'Delete ' + c.title" (click)="remove.emit(c.id)">
              ×
            </button>
          </li>
        }
      </ul>
    </nav>
  `,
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
    li:hover .delete,
    li.active .delete,
    .delete:focus-visible {
      opacity: 1;
    }
    .delete:hover {
      color: #b00020;
    }
    @media (hover: none) {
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
}
