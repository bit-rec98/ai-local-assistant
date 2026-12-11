import { TestBed } from '@angular/core/testing';
import { ChatSidebarComponent } from './chat-sidebar.component';

describe('ChatSidebarComponent', () => {
  it('lists conversations, marks the active one and emits actions', () => {
    const fixture = TestBed.createComponent(ChatSidebarComponent);
    fixture.componentRef.setInput('conversations', [
      { id: 'a', title: 'First', updatedAt: '' },
      { id: 'b', title: '<b>Second</b>', updatedAt: '' },
    ]);
    fixture.componentRef.setInput('activeId', 'b');
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const items = el.querySelectorAll('li');
    expect(items.length).toBe(2);
    expect(items[1]!.classList).toContain('active');
    // Titles are user text: shown as text, never as HTML.
    expect(el.querySelector('li b')).toBeNull();

    const opened: string[] = [];
    const removed: string[] = [];
    fixture.componentInstance.open.subscribe((id) => opened.push(id));
    fixture.componentInstance.remove.subscribe((id) => removed.push(id));
    (items[0]!.querySelector('.open') as HTMLButtonElement).click();
    (items[1]!.querySelector('.delete') as HTMLButtonElement).click();
    expect(opened).toEqual(['a']);
    expect(removed).toEqual(['b']);
  });
});
