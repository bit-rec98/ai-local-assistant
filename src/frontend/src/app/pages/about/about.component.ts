import { Component, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SITE_LINKS } from '../../core/site-links';

@Component({
    selector: 'app-about',
    imports: [RouterLink],
    templateUrl: './about.component.html',
    changeDetection: ChangeDetectionStrategy.Eager,
    styleUrl: './about.component.scss'
})
export class AboutComponent {
  protected readonly links = SITE_LINKS;

  protected readonly features = [
    {
      title: 'Streaming answers',
      text: 'Replies from Google Gemini appear token by token, relayed through an Express API over Server-Sent Events, with retries and a fallback model when the provider is busy.',
    },
    {
      title: 'Readable output',
      text: 'Answers are rendered as Markdown with highlighted, copyable code blocks. The HTML is sanitized first, since model output is treated as untrusted.',
    },
    {
      title: 'Saved conversations',
      text: 'Chats are stored in Postgres and can be reopened and continued. Row Level Security keeps every user to their own conversations.',
    },
    {
      title: 'Accounts and fair use',
      text: 'Email or Google sign-in through Supabase Auth. Every request carries a verified token, and daily quotas per user and for the whole app keep the free LLM tier from being drained.',
    },
  ];

  protected readonly stack = [
    { layer: 'Frontend', tech: 'Angular 22 (standalone components, signals), hosted on Netlify' },
    { layer: 'API', tech: 'Node.js 22 + Express 5 in strict TypeScript, hosted on Render' },
    { layer: 'Model', tech: 'Google Gemini through its OpenAI-compatible endpoint' },
    { layer: 'Auth & data', tech: 'Supabase Auth and Postgres with Row Level Security' },
    { layer: 'Quality', tech: 'Backend, frontend and database tests on every pull request (GitHub Actions)' },
  ];

  protected readonly docs = [
    { file: 'architecture.md', label: 'Architecture' },
    { file: 'security.md', label: 'Security and threat model' },
    { file: 'authentication.md', label: 'Authentication and quotas' },
    { file: 'decisions.md', label: 'Design decisions' },
  ];
}
