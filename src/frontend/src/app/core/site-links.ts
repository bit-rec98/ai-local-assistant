/** Public links shown on the About and Contact pages and in the footer. Empty entries are hidden. */
export interface SiteLink {
  label: string;
  url: string;
  description: string;
}

const REPOSITORY = 'https://github.com/bit-rec98/ai-local-assistant';

export const SITE_LINKS = {
  repository: REPOSITORY,
  /** Docs on the default branch (HEAD), so links follow whatever is deployed. */
  docs: `${REPOSITORY}/tree/HEAD/docs`,
  doc: (file: string) => `${REPOSITORY}/blob/HEAD/docs/${file}`,
  issues: `${REPOSITORY}/issues`,
} as const;

export const CONTACT_LINKS: SiteLink[] = [
  { label: 'GitHub', url: 'https://github.com/bit-rec98', description: 'Profile and other projects' },
  { label: 'LinkedIn', url: 'https://www.linkedin.com/in/recabarren-cristian/', description: 'Professional profile' },
  { label: 'Portfolio', url: 'https://dotcristian.netlify.app/', description: 'More of my work' },
].filter((link) => link.url);
