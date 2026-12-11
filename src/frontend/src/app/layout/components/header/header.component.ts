import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { routes } from '../../utils/routes';
import { RouteModel } from '../../utils/route.model';
import { AuthService } from '../../../core/services/auth/auth.service';

@Component({
    selector: 'app-header',
    imports: [RouterLink, RouterLinkActive],
    templateUrl: './header.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './header.component.scss'
})
export class HeaderComponent {
  protected readonly auth = inject(AuthService);
  readonly routes: RouteModel[] = routes;
}
