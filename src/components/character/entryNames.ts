/**
 * Names of rules content in the user's language, also of content a character
 * can't use any more. Apart from the other rules texts (labels.ts), so pages
 * that only name items, such as the shops, don't load the texts of the
 * character sheet (plan documentation/20261223_audit_2a_fixplan.md, S8).
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/characterWizard';
import { refKey, type RulesContent } from '../../lib/rules/srd521/content';
import { formerLineage, type CharacterReferences } from '../../lib/rules/srd521/references';
import { localize, parseContentRef, type ContentKind, type LocalizedText } from '../../lib/srd/content';
import { formatMessage } from '../../lib/ui/format';

export interface EntryNames {
  entry: (kind: ContentKind, ref: string | null | undefined) => string;
  /** Name of a choice from a previous campaign; null for every other reference */
  former: (ref: string) => string | null;
}

/** `references`: see `createRulesLabels` */
export function createEntryNames(
  dictionary: TranslationDictionary,
  locale: string,
  content: RulesContent,
  references: CharacterReferences = {},
): EntryNames {
  const choices = dictionary.characterWizard.choices;
  const text = (value: LocalizedText) => localize(value, locale, ['en']);
  const former = (ref: string): string | null => {
    const lineage = formerLineage(ref);
    if (!lineage) return null;
    return references[lineage] ? text(references[lineage].name) : choices.formerCampaign;
  };
  const entry: EntryNames['entry'] = (kind, ref) => {
    if (!ref) return '';
    const formerName = former(ref);
    if (formerName !== null) return references[formerLineage(ref) ?? ''] ? `${formerName} (${choices.formerCampaign})` : formerName;
    const found = content.get(kind, ref);
    if (found) return text(found.name);
    // Campaign content this character can't use (any more): the name its sheet remembers, never the id
    const parsed = parseContentRef(ref);
    if (parsed?.source !== 'campaign') return refKey(ref);
    const known = Object.values(references).find((reference) => reference.contentId === parsed.contentId);
    return known ? formatMessage(choices.unavailableNamed, { name: text(known.name) }) : choices.unavailableContent;
  };
  return { entry, former };
}
