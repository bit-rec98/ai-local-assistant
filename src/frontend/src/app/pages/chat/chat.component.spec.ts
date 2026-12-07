import { TestBed } from '@angular/core/testing';
import { ChatComponent } from './chat.component';
import { ChatService } from '../../core/services/chat/chat.service';

describe('ChatComponent', () => {
  let stream: jasmine.Spy;

  beforeEach(async () => {
    stream = jasmine.createSpy('stream');
    await TestBed.configureTestingModule({
      imports: [ChatComponent],
      providers: [{ provide: ChatService, useValue: { stream } }],
    }).compileComponents();
  });

  it('appends streamed deltas to the assistant reply', async () => {
    stream.and.callFake(async (_msgs: unknown, onDelta: (t: string) => void) => {
      onDelta('Hello');
      onDelta(' there');
    });
    const component = TestBed.createComponent(ChatComponent).componentInstance;
    component.draft = 'hi';
    await component.send();

    expect(component.messages()).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'Hello there' },
    ]);
    expect(component.loading()).toBeFalse();
  });

  it('shows the error and drops the empty reply when the request fails', async () => {
    stream.and.rejectWith(new Error('boom'));
    const component = TestBed.createComponent(ChatComponent).componentInstance;
    component.draft = 'hi';
    await component.send();

    expect(component.error()).toBe('boom');
    expect(component.messages()).toEqual([{ role: 'user', content: 'hi' }]);
  });
});
