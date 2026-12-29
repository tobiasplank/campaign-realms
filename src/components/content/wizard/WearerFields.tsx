/**
 * "Only for" of a campaign item (house rule, src/lib/items/wearers.ts):
 * species, classes, backgrounds, sizes and certain characters who may equip
 * it. The names are stored with the references, so players read them even
 * for entries they don't know.
 */
import { useEffect, useMemo, useState } from 'react';
import Checkbox from '../../base/Checkbox';
import ComboboxField, { type ComboboxOption } from '../../base/ComboboxField';
import Toggle from '../../base/Toggle';
import type { CharacterName } from '../UnlockEditor';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/wearers';
import type { CampaignKeys } from '../../../lib/campaign/keys';
import type { CampaignLibrary } from '../../../lib/campaignContent/library';
import { srdKey, type SrdIndexEntry } from '../../../lib/campaignContent/resolve';
import type { Identity } from '../../../lib/crypto/identity';
import { wearersText } from '../../../lib/items/wearerView';
import { npcNames } from '../../../lib/npcs/client';
import { refKey } from '../../../lib/rules/srd521/content';
import { localize, parseContentRef, type LocalizedText } from '../../../lib/srd/content';
import { SIZES, WEARER_CHARACTERS_MAX, WEARER_ENTRIES_MAX, type ItemWearers } from '../../../lib/srd/schema';
import { compareLabels } from '../../../lib/ui/collate';
import { formatMessage } from '../../../lib/ui/format';

const FIELDS = [
  ['species', 'species'],
  ['classes', 'class'],
  ['backgrounds', 'background'],
] as const;

interface WearerFieldsProps {
  value: ItemWearers | null;
  onChange: (value: ItemWearers | null) => void;
  srd: readonly SrdIndexEntry[];
  library: CampaignLibrary;
  excluded: ReadonlySet<string>;
  /** The campaign's characters; null while they load */
  characters: readonly CharacterName[] | null;
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function WearerFields({ value, onChange, srd, library, excluded, characters, campaignId, keys, identity, dictionary, lang }: WearerFieldsProps) {
  const t = dictionary.wearers.form;
  const on = value !== null;
  const [npcs, setNpcs] = useState<CharacterName[]>([]);
  useEffect(() => {
    if (!on) return;
    let active = true;
    npcNames(campaignId, keys, identity)
      .then((names) => active && setNpcs([...names].map(([id, name]) => ({ id, name }))))
      .catch((err: unknown) => console.error('[content] Loading NPC names failed:', err));
    return () => {
      active = false;
    };
  }, [on, campaignId, keys, identity]);

  // References carry no revision that matters: an entry is found again by its key
  const entries = useMemo(() => {
    const of = (kind: (typeof FIELDS)[number][1]) =>
      new Map<string, { ref: string; name: LocalizedText }>([
        ...srd.filter((entry) => entry.kind === kind && !excluded.has(srdKey(kind, entry.slug))).map((entry) => [entry.slug, { ref: `srd:${kind}:${entry.slug}`, name: entry.name }] as const),
        ...library.entries
          .filter((entry) => entry.kind === kind && !parseContentRef(entry.payload.lineageId))
          .map((entry) => [entry.id, { ref: `campaign:${entry.id}@${entry.handle.revision}`, name: entry.payload.name }] as const),
      ]);
    return { species: of('species'), classes: of('class'), backgrounds: of('background') };
  }, [srd, library, excluded]);

  /** One field changed; an empty one goes */
  const set = <K extends keyof ItemWearers>(key: K, list: NonNullable<ItemWearers[K]>) => {
    const { [key]: _before, ...rest } = value ?? {};
    onChange(list.length > 0 ? { ...rest, [key]: list } : rest);
  };
  const words = { searchLabel: t.search, clearLabel: dictionary.ui.clearSearch, removeLabel: t.remove, noMatches: t.noMatches };
  const people = [...(characters ?? []), ...npcs].map(({ id, name }): ComboboxOption => ({ value: id, label: name })).sort((a, b) => compareLabels(a.label, b.label, lang));
  const sizes = value?.sizes ?? [];
  const asks = value !== null && (value.species || value.classes || value.backgrounds || value.sizes);
  const ownNamed = FIELDS.some(([key]) => value?.[key]?.some((entry) => parseContentRef(entry.ref)?.source === 'campaign'));
  return (
    <div className="space-y-3">
      <Toggle checked={on} onChange={(next) => onChange(next ? {} : null)} label={t.toggle} description={t.toggleHint} />
      {value && (
        <div className="realm-surface space-y-4 rounded-xl border border-line-subtle p-4">
          <div className="grid gap-4 sm:grid-cols-2">
            {FIELDS.map(([key]) => {
              const known = entries[key];
              const chosen = value[key] ?? [];
              return (
                <ComboboxField
                  key={key}
                  {...words}
                  searchLabel={formatMessage(t.search, { field: t[key] })}
                  label={t[key]}
                  options={[...known].map(([entryKey, entry]) => ({ value: entryKey, label: localize(entry.name, lang, ['en']) })).sort((a, b) => compareLabels(a.label, b.label, lang))}
                  value={chosen.map((entry) => refKey(entry.ref))}
                  // An entry chosen before keeps its stored name, also when it is gone since
                  onChange={(keysNow) => set(key, keysNow.flatMap((entryKey) => known.get(entryKey) ?? chosen.find((entry) => refKey(entry.ref) === entryKey) ?? []))}
                  labelOf={(entryKey) => localize(chosen.find((entry) => refKey(entry.ref) === entryKey)?.name ?? {}, lang, ['en'])}
                  placeholder={chosen.length > 0 ? t.more : t.everyone}
                  max={WEARER_ENTRIES_MAX}
                />
              );
            })}
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-fg">{t.sizes}</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-2">
                {SIZES.map((size) => (
                  <Checkbox key={size} checked={sizes.includes(size)} onChange={(add) => set('sizes', SIZES.filter((entry) => (entry === size ? add : sizes.includes(entry))))} label={dictionary.rules.sizes[size]} />
                ))}
              </div>
            </fieldset>
          </div>
          <div className="border-t border-line-subtle pt-4">
            <ComboboxField
              {...words}
              searchLabel={formatMessage(t.search, { field: t.characters })}
              label={t.characters}
              hint={t.charactersHint}
              options={people}
              value={value.characters ?? []}
              onChange={(ids) => set('characters', ids)}
              labelOf={() => (characters ? t.gone : null)}
              placeholder={value.characters ? t.more : t.nobody}
              max={WEARER_CHARACTERS_MAX}
            />
          </div>
          <div role="status" className="space-y-1 text-xs text-fg-secondary">
            <p>{asks || value.characters ? formatMessage(dictionary.wearers.only, { who: wearersText(value, dictionary.wearers.who, dictionary.rules.sizes, lang) }) : t.nothing}</p>
            {asks && Object.keys(value).filter((key) => key !== 'characters').length > 1 && <p>{t.all}</p>}
            {ownNamed && <p>{t.namesShown}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
