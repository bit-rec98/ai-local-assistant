/**
 * CORS origin handling.
 *
 * Browsers send the Origin header as `scheme://host[:port]`: lowercase, no path, no trailing slash.
 * ALLOWED_ORIGINS is typed by hand in hosting dashboards, so entries are normalized to that form
 * (quotes, trailing slashes and paths are common copy-paste mistakes) before comparing.
 */

export interface OriginMatcher {
  /** Normalized entries, for logging. */
  readonly entries: string[];
  /** Entries that could not be parsed as an origin and are ignored. */
  readonly invalid: string[];
  isAllowed(origin: string): boolean;
}

/** Turns "  'https://My-App.netlify.app/' " into "https://my-app.netlify.app". Returns null if invalid. */
export function normalizeOrigin(raw: string): string | null {
  const value = raw.trim().replace(/^['"]|['"]$/g, '').trim();
  if (!value) return null;

  // Wildcards are not valid URLs, so swap them for a placeholder label while parsing.
  const placeholder = 'wildcard-placeholder';
  try {
    const url = new URL(value.replaceAll('*', placeholder));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.origin.replaceAll(placeholder, '*');
  } catch {
    return null;
  }
}

const escapeRegExp = (s: string) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

export function createOriginMatcher(list: string[]): OriginMatcher {
  const entries: string[] = [];
  const invalid: string[] = [];
  for (const raw of list) {
    const normalized = normalizeOrigin(raw);
    if (normalized) entries.push(normalized);
    else if (raw.trim()) invalid.push(raw);
  }

  const exact = new Set(entries.filter((e) => !e.includes('*')));
  // "*" matches one DNS label fragment: letters, digits and hyphens (no dots).
  const patterns = entries
    .filter((e) => e.includes('*'))
    .map((e) => new RegExp(`^${e.split('*').map(escapeRegExp).join('[a-z0-9-]+')}$`));

  return {
    entries,
    invalid,
    isAllowed(origin: string) {
      const normalized = normalizeOrigin(origin);
      if (!normalized) return false;
      return exact.has(normalized) || patterns.some((p) => p.test(normalized));
    },
  };
}
