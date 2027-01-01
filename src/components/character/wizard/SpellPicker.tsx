/**
 * SpellPicker: chooses spells for a cantrip or spell slot. Filters by name,
 * spell level and properties, shows casting time, range and flags, and the
 * full spell text in a side drawer, so the list keeps its place. Spells the
 * character has elsewhere are locked and say why. A long list shows its
 * beginning first, what was chosen before at the top.
 */
import { useMemo, useState } from 'react';
import { useWizardFilter } from '../../base/wizard/WizardSearch';
import { later } from '../../base/Later';
import SearchField from '../../base/SearchField';
import DetailDrawer from '../../base/DetailDrawer';
import Button from '../../base/Button';
import { withoutMarks } from '../../../lib/campaignContent/shownText';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ChoiceSlot, ContentEntry } from '../../../lib/rules/srd521/types';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import type { RulesLabels } from '../labels';
import SpellPicture, { spellLevelLabel, spellSubtitle } from '../SpellPicture';
import { SCHOOL_ICONS } from '../schoolIcons';
import { ChoiceList, ChoiceRow, ChoiceWords } from './choice';
import { thingPicture } from './optionPictures';
import { compareLabels } from '../../../lib/ui/collate';

/** Reads what the spell does from its text, which only an opened drawer needs */
const SpellDetails = later(() => import('./SpellDetails'), { spinner: true });

interface SpellPickerProps {
  slot: ChoiceSlot;
  picks: string[];
  onChange: (picks: string[]) => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Spells the character already has elsewhere, with the reason shown on the card */
  takenBy?: ReadonlyMap<string, string>;
  /** Spells chosen at an earlier level: stay chosen (level up) */
  kept?: ReadonlySet<string>;
  /** Chosen spells that are ready without it: their place is free for another one */
  anyway?: ReadonlySet<string>;
}

type Property = 'chosen' | 'ritual' | 'concentration';

/** As many of a long list show at first */
const FIRST = 8;

export default function SpellPicker({ slot, picks, onChange, content, labels, dictionary, takenBy, kept, anyway }: SpellPickerProps) {
  const t = dictionary.characterWizard.spellPicker;
  const { choices } = dictionary.characterWizard;
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('all');
  const [property, setProperty] = useState<Property | null>(null);
  const [all, setAll] = useState(false);
  const [before] = useState<ReadonlySet<string>>(() => new Set(picks));
  const [detailRef, setDetailRef] = useState<string | null>(null);

  const spells = useMemo(
    () =>
      (slot.options ?? [])
        .map((ref) => content.get('spell', ref))
        .filter((spell): spell is ContentEntry<'spell'> => spell !== null)
        .sort((a, b) => Number(before.has(b.ref)) - Number(before.has(a.ref)) || a.data.level - b.data.level || compareLabels(labels.text(a.name), labels.text(b.name))),
    [slot.options, content, labels, before],
  );
  const levels = useMemo(() => [...new Set(spells.map((spell) => spell.data.level))], [spells]);
  const needle = query.trim().toLocaleLowerCase();
  // The wizard's step search narrows the list too (names in every language)
  const stepFilter = useWizardFilter();
  const visible = spells.filter(
    (spell) =>
      (level === 'all' || String(spell.data.level) === level) &&
      (property === null || (property === 'chosen' ? picks.includes(spell.ref) : spell.data[property] === true)) &&
      (!needle || labels.text(spell.name).toLocaleLowerCase().includes(needle)) &&
      stepFilter.matches(Object.values(spell.name)),
  );
  const shown = all || needle || stepFilter.active || visible.length <= FIRST + 2 ? visible : visible.slice(0, Math.max(FIRST, before.size));
  const properties: Property[] = [...(picks.length > 0 || property === 'chosen' ? ['chosen' as const] : []), ...(['ritual', 'concentration'] as const).filter((key) => spells.some((spell) => spell.data[key] === true))];
  const role = slot.count === 1 ? 'radio' : 'checkbox';
  const full = picks.length >= slot.count;
  const detail = detailRef ? (spells.find((spell) => spell.ref === detailRef) ?? null) : null;

  const toggle = (ref: string) => {
    if (kept?.has(ref)) return;
    if (picks.includes(ref)) onChange(picks.filter((pick) => pick !== ref));
    else if (slot.count === 1) onChange([ref]);
    else if (!full) onChange([...picks, ref]);
  };

  return (
    <div className="space-y-3">
      <SearchField label={t.search} hideLabel value={query} onChange={setQuery} placeholder={t.search} clearLabel={dictionary.ui.clearSearch} />
      <div className="flex flex-wrap gap-x-5">
        {levels.length > 1 && (
          <ChoiceWords
            label={t.level}
            role="radio"
            onSelect={setLevel}
            words={[{ value: 'all', label: t.allLevels, checked: level === 'all' }, ...levels.map((value) => ({ value: String(value), label: value === 0 ? dictionary.rules.cantrip : formatMessage(dictionary.rules.spellLevel, { level: value }), checked: level === String(value) }))]}
          />
        )}
        {properties.length > 0 && (
          <ChoiceWords
            label={t.properties}
            role="checkbox"
            onSelect={(value) => setProperty((current) => properties.find((key) => key === value && key !== current) ?? null)}
            words={properties.map((value) => ({ value, label: t[value], checked: property === value }))}
          />
        )}
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.noResults}</p>
      ) : (
        <>
          <ChoiceList label={labels.slotTitle(slot)} role={role}>
            {shown.map((spell) => {
              const checked = picks.includes(spell.ref);
              const reason = takenBy?.get(spell.ref);
              const fixed = checked && (kept?.has(spell.ref) ?? false);
              const locked = fixed || (reason !== undefined && !checked);
              const name = labels.text(spell.name);
              const { data } = spell;
              const words = [levels.length > 1 ? spellLevelLabel(data.level, dictionary) : null, withoutMarks(labels.text(data.castingTime)), labels.text(data.range), data.concentration ? t.concentration : null, data.ritual ? t.ritual : null];
              return (
                <ChoiceRow
                  key={spell.ref}
                  role={role}
                  title={name}
                  text={words.filter(Boolean).join(' · ')}
                  origin={labels.origin(spell.ref)}
                  picture={thingPicture('spell', spell, SCHOOL_ICONS[data.school])}
                  checked={checked}
                  locked={locked}
                  disabled={locked || (!checked && full && slot.count !== 1)}
                  hint={fixed ? choices.kept : reason && checked ? formatMessage(choices.takenConflict, { reason }) : (reason ?? (checked && anyway?.has(spell.ref) ? choices.alwaysAnyway : spell.requiresApproval ? choices.needsApproval : undefined))}
                  hintTone={reason && checked ? 'warning' : undefined}
                  onSelect={() => toggle(spell.ref)}
                  info={{ label: formatMessage(choices.detailsOf, { name }), open: () => setDetailRef(spell.ref) }}
                />
              );
            })}
          </ChoiceList>
          {shown.length < visible.length && (
            <div className="text-center">
              <Button onClick={() => setAll(true)}>{formatMessage(t.showAll, { count: visible.length })}</Button>
            </div>
          )}
        </>
      )}
      {detail && (
        <DetailDrawer
          open
          title={labels.text(detail.name)}
          subtitle={spellSubtitle(detail, dictionary)}
          picture={<SpellPicture spell={detail} />}
          onClose={() => setDetailRef(null)}
          closeLabel={dictionary.ui.close}
          footer={
            (takenBy?.has(detail.ref) && !picks.includes(detail.ref)) || kept?.has(detail.ref) ? undefined : picks.includes(detail.ref) ? (
              <Button variant="secondary" icon="close" onClick={() => toggle(detail.ref)}>
                {t.deselect}
              </Button>
            ) : (
              <Button variant="primary" icon="check" disabled={full && slot.count !== 1} onClick={() => toggle(detail.ref)}>
                {t.select}
              </Button>
            )
          }
        >
          <SpellDetails spell={detail} labels={labels} dictionary={dictionary} />
        </DetailDrawer>
      )}
    </div>
  );
}
