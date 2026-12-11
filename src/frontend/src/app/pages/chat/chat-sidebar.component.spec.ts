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

describe('ChatSidebarComponent renaming', () => {
  function setup() {
    const fixture = TestBed.createComponent(ChatSidebarComponent);
    fixture.componentRef.setInput('conversations', [{ id: 'a', title: 'Old title', updatedAt: '' }]);
    fixture.detectChanges();
    const renamed: { id: string; title: string }[] = [];
    fixture.componentInstance.rename.subscribe((r) => renamed.push(r));
    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('.rename') as HTMLButtonElement).click();
    fixture.detectChanges();
    const input = el.querySelector('input.title-input') as HTMLInputElement;
    return { fixture, el, input, renamed };
  }

  const press = (input: HTMLInputElement, key: string) => input.dispatchEvent(new KeyboardEvent('keydown', { key }));

  it('edits the title in place and emits it on Enter', () => {
    const { fixture, el, input, renamed } = setup();
    expect(input.value).toBe('Old title');

    input.value = '  New title ';
    press(input, 'Enter');
    fixture.detectChanges();

    expect(renamed).toEqual([{ id: 'a', title: 'New title' }]);
    expect(el.querySelector('input.title-input')).toBeNull();
  });

  it('emits once when Enter is followed by blur', () => {
    const { fixture, input, renamed } = setup();
    input.value = 'New title';
    press(input, 'Enter');
    input.dispatchEvent(new FocusEvent('blur'));
    fixture.detectChanges();
    expect(renamed.length).toBe(1);
  });

  it('does not emit on Escape, or for an empty or unchanged title', () => {
    for (const [value, key] of [
      ['Changed', 'Escape'],
      ['   ', 'Enter'],
      ['Old title', 'Enter'],
    ]) {
      const { fixture, input, renamed } = setup();
      input.value = value!;
      press(input, key!);
      fixture.detectChanges();
      expect(renamed, `${key} with "${value}"`).toEqual([]);
    }
  });
});
