import { Component, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth/auth.service';
import { MIN_PASSWORD_LENGTH } from '../register/register.component';

/** Opened from the password-reset email; Supabase signs the user in via the link first. */
@Component({
    selector: 'app-reset-password',
    imports: [FormsModule, RouterLink],
    changeDetection: ChangeDetectionStrategy.Eager,
    templateUrl: './reset-password.component.html'
})
export class ResetPasswordComponent {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly minLength = MIN_PASSWORD_LENGTH;

  password = '';
  confirm = '';
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);

  async submit(): Promise<void> {
    if (this.password.length < MIN_PASSWORD_LENGTH) {
      this.error.set(`Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`);
      return;
    }
    if (this.password !== this.confirm) {
      this.error.set('The passwords do not match.');
      return;
    }
    this.busy.set(true);
    const { error } = await this.auth.updatePassword(this.password);
    this.busy.set(false);
    if (error) this.error.set(error);
    else await this.router.navigate(['/chat']);
  }
}
