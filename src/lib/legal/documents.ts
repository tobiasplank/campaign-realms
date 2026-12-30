/**
 * Localized legal texts (src/legal/<locale>/<name>.md). Long legal texts are
 * Markdown files instead of i18n strings; every locale needs every document.
 */
import type { AstroComponentFactory } from 'astro/runtime/server/index.js';
import type { Locale } from '../../i18n';

export type LegalDocument = 'imprint' | 'privacy';

/** Date of the last change of the texts, shown on the pages */
export const LEGAL_UPDATED = '2026-12-30';

export interface LegalHeading {
  slug: string;
  text: string;
}

interface MarkdownModule {
  Content: AstroComponentFactory;
  getHeadings: () => (LegalHeading & { depth: number })[];
}

const documents = import.meta.glob<MarkdownModule>('../../legal/*/*.md', { eager: true });

function moduleOf(name: LegalDocument, locale: Locale): MarkdownModule {
  const module = documents[`../../legal/${locale}/${name}.md`] ?? documents[`../../legal/en/${name}.md`];
  if (!module) throw new Error(`Legal document missing: ${name}`);
  return module;
}

export const legalDocument = (name: LegalDocument, locale: Locale): AstroComponentFactory => moduleOf(name, locale).Content;

/** The main parts of a text, for its table of contents */
export const legalHeadings = (name: LegalDocument, locale: Locale): LegalHeading[] => moduleOf(name, locale).getHeadings().filter(({ depth }) => depth === 2).map(({ slug, text }) => ({ slug, text }));
