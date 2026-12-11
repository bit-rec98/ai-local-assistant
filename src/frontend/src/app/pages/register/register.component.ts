import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth/auth.service';

export const MIN_PASSWORD_LENGTH = 8;

@Component({
    selector: 'app-register',
    imports: [FormsModule, RouterLink],
    changeDetection: ChangeDetectionStrategy.Eager,
    templateUrl: './register.component.html'
})
export class RegisterComponent {
  protected readonly auth = inject(AuthService);
  protected readonly minLength = MIN_PASSWORD_LENGTH;

  email = '';
  password = '';
  confirm = '';
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** Set after sign-up: the user must confirm their email before signing in. */
  readonly sentTo = signal<string | null>(null);

  async submit(): Promise<void> {
    if (this.busy()) return;
    if (this.password.length < MIN_PASSWORD_LENGTH) {
      this.error.set(`Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`);
      return;
    }
    if (this.password !== this.confirm) {
      this.error.set('The passwords do not match.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const email = this.email.trim();
    const { error } = await this.auth.signUp(email, this.password);
    this.busy.set(false);
    if (error) this.error.set(error);
    else this.sentTo.set(email);
  }

  async google(): Promise<void> {
    this.error.set(null);
    const { error } = await this.auth.signInWithGoogle();
    if (error) this.error.set(error);
  }
}
