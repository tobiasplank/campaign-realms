/**
 * The CC-BY-4.0 notice under SRD texts (`[LEGAL-2]`, audit WP-07): the short
 * statement with a link to the full attribution in the imprint
 * (`/imprint#srd-license`), the adaptation note for entries a platform admin
 * changed (phase I1 of 20261214_plan_content_images_and_srd_editing.md) or a
 * campaign changed (variants), and the image credit.
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/assistant';
import '../../i18n/parts/base';
import { formatMessage } from '../../lib/ui/format';
import type { SrdEdition } from '../../lib/srd/schema';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import type { AiStage } from '../../lib/campaignContent/aiMark';
import { AiStageTag } from '../campaign/assistant/AiTag';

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
  /** SRD 5.1 creatures (S6): names that edition; the German text is our own translation */
  edition?: SrdEdition;
  className?: string;
}

export default function SrdNotice({ dictionary, modified, variant, taken, credit, edition, className = '' }: SrdNoticeProps) {
  const t = dictionary.srdEntry;
  return (
    <p className={`text-2xs text-fg-faint ${className}`}>
      {edition === '5.1' ? (taken ? t.taken51 : t.notice51) : taken ? t.taken : t.notice}
      {modified && ` ${t.modified}`}
      {variant && ` ${t.variant}`}
      {credit && ` ${formatMessage(t.imageCredit, { credit })}`}{' '}
      <a href={SRD_LICENSE_HREF} className="underline hover:text-fg-muted">
        {t.licenseLink}
      </a>
    </p>
  );
}

/**
 * The one notice under a character sheet; a second line names the SRD 5.1
 * when the species or a held item comes from it (Half-Elf, Half-Orc,
 * Restorative Ointment; plan 20261217_plan_srd_magic_items.md, M3 and M4)
 */
export function SheetSrdNotice({ dictionary, sheet, content, className = '' }: { dictionary: TranslationDictionary; sheet: CharacterSheet; content: RulesContent; className?: string }) {
  const species = sheet.features.find((feature) => feature.source === 'species')?.ref;
  const items = sheet.carried ?? sheet.equipment.items;
  const edition = (species ? content.get('species', species)?.data.edition : undefined) ?? items.map((line) => content.get('item', line.item)?.data.edition).find(Boolean);
  return (
    <div className={`space-y-1 ${className}`}>
      <SrdNotice dictionary={dictionary} />
      {edition && <SrdNotice dictionary={dictionary} edition={edition} />}
    </div>
  );
}

/**
 * The notice under the text of a rules entry, when it comes from the SRD;
 * campaign content carries none, but the AI tag when the assistant worked on
 * it (seen only by readers who see the content)
 */
export function EntryNotice({ dictionary, entry, className }: { dictionary: TranslationDictionary; entry: { ref: string; modified?: true; ai?: AiStage }; className?: string }) {
  if (!entry.ref.startsWith('srd:')) return entry.ai ? <p className={className}><AiStageTag labels={dictionary.assistant} marked={entry.ai} /></p> : null;
  return <SrdNotice dictionary={dictionary} modified={entry.modified} className={className} />;
}
