import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AboutComponent } from './about.component';

describe('AboutComponent', () => {
  it('renders the feature cards and links to the docs in the repository', () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(AboutComponent);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;

    expect(el.querySelectorAll('.card').length).toBe(4);
    const external = Array.from(el.querySelectorAll<HTMLAnchorElement>('.docs a'));
    expect(external.length).toBe(5);
    for (const a of external) {
      expect(a.href).toMatch(/^https:\/\/github\.com\/bit-rec98\/ai-local-assistant/);
      expect(a.rel).toContain('noopener');
    }
  });
});
