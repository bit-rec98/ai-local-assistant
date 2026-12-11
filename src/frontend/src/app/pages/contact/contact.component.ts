import { Component, ChangeDetectionStrategy } from '@angular/core';
import { CONTACT_LINKS, SITE_LINKS } from '../../core/site-links';

@Component({
  selector: 'app-contact',
  templateUrl: './contact.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './contact.component.scss',
})
export class ContactComponent {
  protected readonly contacts = CONTACT_LINKS;
  protected readonly links = SITE_LINKS;
}
