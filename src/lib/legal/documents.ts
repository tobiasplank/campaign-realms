/**
 * Localized legal texts (src/legal/<locale>/<name>.md). Long legal texts are
 * Markdown files instead of i18n strings; every locale needs every document.
 */
import type { AstroComponentFactory } from 'astro/runtime/server/index.js';
import type { Locale } from '../../i18n';

export type LegalDocument = 'imprint' | 'privacy';

/** Date of the last change of the texts, shown on the pages */
export const LEGAL_UPDATED = '2026-12-24';

interface MarkdownModule {
  Content: AstroComponentFactory;
}

const documents = import.meta.glob<MarkdownModule>('../../legal/*/*.md', { eager: true });

export function legalDocument(name: LegalDocument, locale: Locale): AstroComponentFactory {
  const module = documents[`../../legal/${locale}/${name}.md`] ?? documents[`../../legal/en/${name}.md`];
  if (!module) throw new Error(`Legal document missing: ${name}`);
  return module.Content;
}
