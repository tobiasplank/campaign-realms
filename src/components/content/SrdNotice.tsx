/**
 * The CC-BY-4.0 notice under SRD texts (`[LEGAL-2]`, audit WP-07): the short
 * statement with a link to the full attribution in the imprint
 * (`/imprint#srd-license`), the adaptation note for entries a platform admin
 * changed (phase I1 of 20261214_plan_content_images_and_srd_editing.md) or a
 * campaign changed (variants), and the image credit.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';

/** Where the full attribution statement lives (heading id in src/legal/<locale>/imprint.md) */
export const SRD_LICENSE_HREF = '/imprint#srd-license';

interface SrdNoticeProps {
  dictionary: TranslationDictionary;
  /** A platform admin changed the entry */
  modified?: boolean;
  /** A campaign variant of the entry */
  variant?: boolean;
  /** SRD text copied into campaign content (an encyclopedia entry, an NPC stat block) that may have been changed */
  taken?: boolean;
  credit?: string;
  className?: string;
}

export default function SrdNotice({ dictionary, modified, variant, taken, credit, className = '' }: SrdNoticeProps) {
  const t = dictionary.srdEntry;
  return (
    <p className={`text-2xs text-fg-faint ${className}`}>
      {taken ? t.taken : t.notice}
      {modified && ` ${t.modified}`}
      {variant && ` ${t.variant}`}
      {credit && ` ${formatMessage(t.imageCredit, { credit })}`}{' '}
      <a href={SRD_LICENSE_HREF} className="underline hover:text-fg-muted">
        {t.licenseLink}
      </a>
    </p>
  );
}

/** The notice under the text of a rules entry, when it comes from the SRD (campaign content carries none) */
export function EntryNotice({ dictionary, entry, className }: { dictionary: TranslationDictionary; entry: { ref: string; modified?: true }; className?: string }) {
  if (!entry.ref.startsWith('srd:')) return null;
  return <SrdNotice dictionary={dictionary} modified={entry.modified} className={className} />;
}
