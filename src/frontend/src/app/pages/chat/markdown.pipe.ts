import { Pipe, PipeTransform, inject } from '@angular/core';
import { DomSanitizer, type SafeHtml } from '@angular/platform-browser';
import { renderMarkdown } from './markdown';

/**
 * Renders model Markdown as HTML. Pure pipe: during streaming only the message that changed is
 * re-rendered. The HTML is already sanitized by DOMPurify (see markdown.ts), which is why it is safe
 * to bypass Angular's own sanitizer here; Angular's sanitizer would also strip the copy buttons.
 */
@Pipe({ name: 'markdown', standalone: true })
export class MarkdownPipe implements PipeTransform {
  private readonly sanitizer = inject(DomSanitizer);

  transform(markdown: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(renderMarkdown(markdown));
  }
}
