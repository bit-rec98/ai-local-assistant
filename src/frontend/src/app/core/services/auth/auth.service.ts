import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { createClient, processLock, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../../../environments/environment';

export interface AuthResult {
  error?: string;
}

/** Turns Supabase auth errors into messages for the user. */
function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'Wrong email or password.';
  if (m.includes('email not confirmed')) return 'Please confirm your email first. Check your inbox for the link.';
  if (m.includes('provider is not enabled')) return 'This sign-in method is not enabled yet.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Too many attempts. Please wait a few minutes and try again.';
  if (m.includes('password should be')) return message;
  return message || 'Something went wrong. Please try again.';
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly router = inject(Router);
  private readonly zone = inject(NgZone);

  /** False when the build has no Supabase settings: sign-in is then unavailable. */
  readonly configured = Boolean(environment.supabaseUrl && environment.supabaseKey);

  private readonly client: SupabaseClient | null = this.configured
    ? // Created outside Angular's zone; processLock avoids a known conflict between zone.js and
      // the browser LockManager that supabase-js uses by default.
      this.zone.runOutsideAngular(() =>
        createClient(environment.supabaseUrl, environment.supabaseKey, {
          auth: { lock: processLock, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
        }),
      )
    : null;

  readonly session = signal<Session | null>(null);
  readonly user = computed(() => this.session()?.user ?? null);

  /** Resolves once the stored session (or one returned in the URL after a redirect) is loaded. */
  readonly ready: Promise<void>;

  constructor() {
    if (!this.client) {
      this.ready = Promise.resolve();
      return;
    }
    this.ready = this.client.auth.getSession().then(({ data }) => this.session.set(data.session));
    this.client.auth.onAuthStateChange((event, session) => {
      this.zone.run(() => {
        this.session.set(session);
        if (event === 'PASSWORD_RECOVERY') this.router.navigate(['/reset-password']);
      });
    });
  }

  /**
   * The Supabase client, signed in as the current user, for data the browser reads and writes
   * directly (chat history). Row Level Security limits it to the user's own rows. Null when
   * Supabase is not configured.
   */
  get db(): SupabaseClient | null {
    return this.client;
  }

  /** A fresh access token for API calls (supabase-js refreshes it when needed). */
  async accessToken(): Promise<string | null> {
    if (!this.client) return null;
    const { data } = await this.client.auth.getSession();
    return data.session?.access_token ?? null;
  }

  async signIn(email: string, password: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Sign-in is not configured.' };
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    return error ? { error: friendly(error.message) } : {};
  }

  /** Creates an account. Supabase sends a confirmation email before the account can sign in. */
  async signUp(email: string, password: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Sign-in is not configured.' };
    const { error } = await this.client.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: `${window.location.origin}/chat` },
    });
    return error ? { error: friendly(error.message) } : {};
  }

  /** Redirects to Google; the user comes back to /chat signed in. */
  async signInWithGoogle(): Promise<AuthResult> {
    if (!this.client) return { error: 'Sign-in is not configured.' };
    const { error } = await this.client.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/chat` },
    });
    return error ? { error: friendly(error.message) } : {};
  }

  async sendPasswordReset(email: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Sign-in is not configured.' };
    const { error } = await this.client.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    return error ? { error: friendly(error.message) } : {};
  }

  async updatePassword(password: string): Promise<AuthResult> {
    if (!this.client) return { error: 'Sign-in is not configured.' };
    const { error } = await this.client.auth.updateUser({ password });
    return error ? { error: friendly(error.message) } : {};
  }

  async signOut(): Promise<void> {
    await this.client?.auth.signOut();
    this.session.set(null);
    await this.router.navigate(['/login']);
  }

  /** Called when the API rejects the session: sign out locally and ask the user to sign in again. */
  async handleExpiredSession(returnUrl = '/chat'): Promise<void> {
    await this.client?.auth.signOut({ scope: 'local' });
    this.session.set(null);
    await this.router.navigate(['/login'], { queryParams: { redirect: returnUrl, expired: 1 } });
  }
}
