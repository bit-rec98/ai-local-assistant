import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

// Note: inject() only works before the first await, so services are looked up up front.

/** Only signed-in users; others go to /login and come back afterwards. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  if (auth.user()) return true;
  return router.createUrlTree(['/login'], { queryParams: { redirect: state.url } });
};

/** Login/register pages: signed-in users go straight to the chat. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.ready;
  return auth.user() ? router.createUrlTree(['/chat']) : true;
};
