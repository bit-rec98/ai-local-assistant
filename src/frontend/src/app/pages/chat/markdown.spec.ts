import { renderMarkdown } from './markdown';

/** Parses rendered HTML into a detached element so tests can query it. */
function render(md: string): HTMLElement {
  const el = document.createElement('div');
  el.innerHTML = renderMarkdown(md);
  return el;
}

describe('renderMarkdown', () => {
  it('formats common Markdown', () => {
    const el = render('# Title\n\nSome **bold** and `code`.\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |');
    expect(el.querySelector('h1')?.textContent).toBe('Title');
    expect(el.querySelector('strong')?.textContent).toBe('bold');
    expect(el.querySelector('p code')?.textContent).toBe('code');
    expect(el.querySelectorAll('li').length).toBe(2);
    expect(el.querySelector('table td')?.textContent).toBe('1');
  });

  it('highlights known languages and adds a copy button', () => {
    const el = render('```ts\nconst x: number = 1;\n```');
    expect(el.querySelector('.code-header span')?.textContent).toBe('ts');
    expect(el.querySelector('button.copy-code')).not.toBeNull();
    expect(el.querySelector('code.hljs .hljs-keyword')?.textContent).toBe('const');
    expect(el.querySelector('code')?.textContent).toBe('const x: number = 1;');
  });

  it('escapes code in unknown languages', () => {
    const el = render('```weird\n<b>not bold</b>\n```');
    expect(el.querySelector('b')).toBeNull();
    expect(el.querySelector('code')?.textContent).toContain('<b>not bold</b>');
  });

  it('opens links in a new tab without opener access', () => {
    const a = render('[docs](https://example.com)').querySelector('a')!;
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer nofollow');
  });

  describe('treats model output as untrusted', () => {
    const attacks: [string, string][] = [
      ['script tag', '<script>window.__xss = 1</script>'],
      ['event handler', '<p onclick="window.__xss = 1">hi</p>'],
      ['img onerror', '<img src=x onerror="window.__xss = 1">'],
      ['markdown image (tracking pixel)', '![x](https://tracker.example/pixel.png)'],
      ['javascript: link', '[click](javascript:window.__xss=1)'],
      ['iframe', '<iframe src="https://example.com"></iframe>'],
      ['style tag', '<style>body{display:none}</style>'],
      ['inline style', '<p style="position:fixed">x</p>'],
      ['form', '<form action="https://evil.example"><input name="p"></form>'],
      ['svg', '<svg onload="window.__xss = 1"></svg>'],
    ];

    for (const [name, payload] of attacks) {
      it(`strips ${name}`, () => {
        const el = render(payload);
        expect(el.querySelector('script, img, iframe, style, form, svg, [onclick], [onerror], [onload], [style]'))
          .withContext(el.innerHTML)
          .toBeNull();
        for (const a of Array.from(el.querySelectorAll('a'))) {
          expect(a.getAttribute('href') ?? '').not.toMatch(/^javascript:/i);
        }
        expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
      });
    }
  });
});
