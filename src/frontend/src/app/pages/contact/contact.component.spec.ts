import { TestBed } from '@angular/core/testing';
import { ContactComponent } from './contact.component';
import { CONTACT_LINKS } from '../../core/site-links';

describe('ContactComponent', () => {
  it('shows only configured links, opened safely in a new tab', () => {
    const fixture = TestBed.createComponent(ContactComponent);
    fixture.detectChanges();
    const links = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a'));

    expect(CONTACT_LINKS.every((l) => l.url)).toBeTrue();
    expect(links.length).toBe(CONTACT_LINKS.length + 1); // + the GitHub issues link
    for (const a of links) {
      expect(a.getAttribute('href')).toMatch(/^https:\/\//);
      expect(a.target).toBe('_blank');
      expect(a.rel).toContain('noopener');
    }
  });
});
