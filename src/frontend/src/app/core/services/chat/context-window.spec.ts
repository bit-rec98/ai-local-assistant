import { ChatMessage, contextWindow } from './chat.service';

const msg = (content: string, role: ChatMessage['role'] = 'user'): ChatMessage => ({ role, content });

describe('contextWindow', () => {
  it('keeps short conversations as they are', () => {
    const messages = [msg('a'), msg('b', 'assistant'), msg('c')];
    expect(contextWindow(messages)).toEqual(messages);
  });

  it('keeps only the most recent messages that fit the count limit', () => {
    const messages = Array.from({ length: 50 }, (_, i) => msg(`m${i}`));
    const window = contextWindow(messages);
    expect(window.length).toBe(40);
    expect(window.at(-1)!.content).toBe('m49');
    expect(window[0]!.content).toBe('m10');
  });

  it('keeps only the most recent messages that fit the character limit', () => {
    const messages = [msg('x'.repeat(20000)), msg('y'.repeat(10000), 'assistant'), msg('z'.repeat(5000))];
    expect(contextWindow(messages).map((m) => m.content[0])).toEqual(['y', 'z']);
  });
});
