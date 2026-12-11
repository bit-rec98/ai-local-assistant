import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth/auth.service';

@Component({
    selector: 'app-login',
    imports: [FormsModule, RouterLink],
    changeDetection: ChangeDetectionStrategy.Eager,
    templateUrl: './login.component.html'
})
export class LoginComponent {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  email = '';
  password = '';
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly info = signal<string | null>(
    this.route.snapshot.queryParamMap.get('expired') ? 'Your session has expired. Please sign in again.' : null,
  );

  /** Only same-site paths, so the redirect parameter cannot send users to another site. */
  private redirectTarget(): string {
    const target = this.route.snapshot.queryParamMap.get('redirect') ?? '/chat';
    return target.startsWith('/') && !target.startsWith('//') ? target : '/chat';
  }

  async submit(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set(null);
    const { error } = await this.auth.signIn(this.email.trim(), this.password);
    this.busy.set(false);
    if (error) this.error.set(error);
    else await this.router.navigateByUrl(this.redirectTarget());
  }

  async google(): Promise<void> {
    this.error.set(null);
    const { error } = await this.auth.signInWithGoogle();
    if (error) this.error.set(error);
  }

  async forgotPassword(): Promise<void> {
    const email = this.email.trim();
    if (!email) {
      this.error.set('Enter your email above first, then click "Forgot password?" again.');
      return;
    }
    this.error.set(null);
    const { error } = await this.auth.sendPasswordReset(email);
    if (error) this.error.set(error);
    else this.info.set(`If an account exists for ${email}, we sent a link to reset the password.`);
  }
}
