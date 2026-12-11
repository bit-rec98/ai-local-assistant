import { Component } from '@angular/core';
import { CONTACT_LINKS, SITE_LINKS } from '../../core/site-links';

@Component({
  selector: 'app-contact',
  standalone: true,
  templateUrl: './contact.component.html',
  styleUrl: './contact.component.scss',
})
export class ContactComponent {
  protected readonly contacts = CONTACT_LINKS;
  protected readonly links = SITE_LINKS;
}
