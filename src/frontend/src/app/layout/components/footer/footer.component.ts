import { Component, ChangeDetectionStrategy } from '@angular/core';
import { SITE_LINKS } from '../../../core/site-links';

@Component({
    selector: 'app-footer',
    imports: [],
    templateUrl: './footer.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './footer.component.scss'
})
export class FooterComponent {
  protected readonly repository = SITE_LINKS.repository;
}
