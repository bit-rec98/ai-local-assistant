import { titleFrom } from './chat-history.service';

describe('titleFrom', () => {
  it('uses the first line of the first message', () => {
    expect(titleFrom('  How do I sort an array?\nI use JavaScript.')).toBe('How do I sort an array?');
  });

  it('collapses whitespace and falls back for empty text', () => {
    expect(titleFrom('a   b\tc')).toBe('a b c');
    expect(titleFrom('   ')).toBe('New chat');
  });

  it('shortens long titles on a word boundary', () => {
    const title = titleFrom('Explain the difference between processes and threads in modern operating systems please');
    expect(title.length).toBeLessThanOrEqual(60);
    expect(title.endsWith('…')).toBeTrue();
    expect(title).toBe('Explain the difference between processes and threads in…');
  });
});
