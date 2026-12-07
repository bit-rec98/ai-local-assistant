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
  /** Wildcard entries that cover a whole shared hosting domain (anyone can register a site there). */
  readonly overlyBroad: string[];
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

// Domains where anyone can create a subdomain. A wildcard covering one of these as a whole
// (e.g. https://*.netlify.app) allows every site on that platform.
const SHARED_HOSTING_SUFFIXES = [
  'netlify.app',
  'vercel.app',
  'onrender.com',
  'github.io',
  'pages.dev',
  'herokuapp.com',
  'web.app',
  'firebaseapp.com',
];

function isOverlyBroad(entry: string): boolean {
  const host = entry.replace(/^https?:\/\//, '').replace(/:\d+$/, '');
  const labels = host.split('.');
  // The wildcard is (part of) the label directly below a shared suffix, or covers a bare TLD+1.
  for (const suffix of SHARED_HOSTING_SUFFIXES) {
    if (host.endsWith(`.${suffix}`)) {
      const sub = host.slice(0, -suffix.length - 1);
      return !sub.includes('.') && sub.replaceAll('*', '') === '';
    }
  }
  return labels.length <= 2 && labels[0] === '*';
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
    overlyBroad: entries.filter((e) => e.includes('*') && isOverlyBroad(e)),
    isAllowed(origin: string) {
      const normalized = normalizeOrigin(origin);
      if (!normalized) return false;
      return exact.has(normalized) || patterns.some((p) => p.test(normalized));
    },
  };
}

/** Makes an attacker-controlled header value safe and bounded for a log line. */
export function forLog(value: string, max = 120): string {
  const clipped = value.length > max ? `${value.slice(0, max)}…` : value;
  return JSON.stringify(clipped);
}
