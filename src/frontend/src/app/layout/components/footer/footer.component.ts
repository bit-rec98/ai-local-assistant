import { Component } from '@angular/core';
import { SITE_LINKS } from '../../../core/site-links';

@Component({
  selector: 'app-footer',
  standalone: true,
  imports: [],
  templateUrl: './footer.component.html',
  styleUrl: './footer.component.scss'
})
export class FooterComponent {
  protected readonly repository = SITE_LINKS.repository;
}
