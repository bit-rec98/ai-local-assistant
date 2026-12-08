import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';
import { signal } from '@angular/core';
import { authGuard, guestGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('auth guards', () => {
  const user = signal<{ id: string } | null>(null);

  beforeEach(() => {
    user.set(null);
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: AuthService, useValue: { ready: Promise.resolve(), user } }],
    });
  });

  const run = (guard: typeof authGuard, url = '/chat') =>
    TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    ) as Promise<boolean | UrlTree>;

  it('sends signed-out users to /login with a redirect back', async () => {
    const result = await run(authGuard);
    const router = TestBed.inject(Router);
    expect(router.serializeUrl(result as UrlTree)).toBe('/login?redirect=%2Fchat');
  });

  it('lets signed-in users into the chat', async () => {
    user.set({ id: 'u1' });
    expect(await run(authGuard)).toBeTrue();
  });

  it('sends signed-in users away from the login page', async () => {
    user.set({ id: 'u1' });
    const result = await run(guestGuard, '/login');
    expect(TestBed.inject(Router).serializeUrl(result as UrlTree)).toBe('/chat');
  });
});
