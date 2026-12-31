/**
 * Languages and items a stat block can name (phase F7): the SRD entries the
 * campaign keeps plus its own entries, as combobox options and as the
 * names the printed lines use. SRD variants keep their SRD slug (like the
 * class choices of spells); campaign entries are referenced with their
 * current revision, older revisions resolve by content id.
 */
import { localize, parseContentRef, type LocalizedText } from '../../../lib/srd/content';
import { refKey } from '../../../lib/rules/srd521/content';
import { ownKey, srdKey, type SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import type { CampaignLibrary } from '../../../lib/campaignContent/library';
import type { StatBlockNames } from '../../../lib/campaignContent/drafts';
import type { SrdName } from '../../../lib/srd/load';
import type { ReferenceLine } from '../../../lib/srd/statBlockText';
import type { ComboboxOption } from '../../base/ComboboxField';

export interface StatBlockChoices {
  languages: ComboboxOption[];
  items: ComboboxOption[];
  names: StatBlockNames;
}

/** What the campaign offers to choose from: its own entries, and the keys that are off */
export interface OfferedChoices {
  entries: CampaignLibrary['entries'];
  excluded: ReadonlySet<string>;
}

/** Without what the campaign disabled, except what `named` (the JSON of a draft or sheet) already holds */
export function offeredChoices({ entries, ruleset }: Pick<CampaignLibrary, 'entries' | 'ruleset'>, named: string): OfferedChoices {
  const own = new Set(entries.filter((entry) => named.includes(entry.id)).map((entry) => ownKey(entry.id)));
  const excluded = new Set(ruleset.manifest.excluded.filter((key) => !own.has(key) && !named.includes(`"${key}"`) && !named.includes(`"${refKey(key)}"`)));
  return { entries: entries.filter((entry) => !excluded.has(ownKey(entry.id))), excluded };
}

interface Named {
  value: string;
  name: LocalizedText;
}

/** `campaign`: what it offers of its own and the keys it disabled. Without one (SRD editing by platform admins, phase I2) only SRD entries are offered */
export function statBlockChoices(srd: readonly SrdIndexEntry[], srdLanguages: readonly SrdName[], campaign: OfferedChoices | null, lang: string): StatBlockChoices {
  const excluded = campaign?.excluded ?? new Set<string>();
  const own = (kind: 'language' | 'item'): Named[] =>
    (campaign?.entries ?? [])
      .filter((entry) => entry.kind === kind && !parseContentRef(entry.payload.lineageId))
      .map((entry) => ({ value: `campaign:${entry.handle.id}@${entry.handle.revision}`, name: entry.payload.name }));
  const languages: Named[] = [
    ...srdLanguages.filter((entry) => !excluded.has(srdKey('language', entry.slug))).map((entry) => ({ value: entry.slug, name: entry.name })),
    ...own('language'),
  ];
  const items: Named[] = [
    ...srd.filter((entry) => entry.kind === 'item' && !excluded.has(srdKey('item', entry.slug))).map((entry) => ({ value: entry.slug, name: entry.name })),
    ...own('item'),
  ];
  const label = (entry: Named) => localize(entry.name, lang);
  const options = (list: Named[]) => list.map((entry) => ({ value: entry.value, label: label(entry) })).sort((a, b) => a.label.localeCompare(b.label, lang));

  const byKey = new Map([...languages, ...items].map((entry) => [refKey(entry.value), entry]));
  const byName = (list: Named[]) => {
    const map = new Map<string, string>();
    // Every language of a name, so a template printed in English still resolves
    for (const entry of list) for (const text of Object.values(entry.name)) if (text) map.set(text.trim().toLowerCase(), entry.value);
    return map;
  };
  const names: Record<ReferenceLine, Map<string, string>> = { languages: byName(languages), gear: byName(items) };
  return {
    languages: options(languages),
    items: options(items),
    names: {
      name: (ref) => {
        const entry = byKey.get(refKey(ref));
        return entry ? label(entry) : null;
      },
      find: (line, name) => names[line].get(name.trim().toLowerCase()) ?? null,
    },
  };
}
