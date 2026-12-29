/**
 * SpellPicker: chooses spells for a cantrip or spell slot. Filters by name
 * and spell level, shows casting time, range, duration and flags, and the
 * full spell text in a side drawer, so the list keeps its place. Spells a feature always prepares are shown as
 * greyed out with their source (always prepared, other choices).
 */
import { EntryNotice } from '../../content/SrdNotice';
import { useMemo, useState } from 'react';
import OptionCard from '../../base/OptionCard';
import { useWizardFilter } from '../../base/wizard/WizardSearch';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import SearchField from '../../base/SearchField';
import DetailDrawer from '../../base/DetailDrawer';
import Button from '../../base/Button';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ChoiceSlot, ContentEntry } from '../../../lib/rules/srd521/types';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/characters';
import { spellEffectFacts } from '../../content/valueFacts';
import type { RulesLabels } from '../labels';
import SpellPicture, { spellLevelLabel, spellSubtitle } from '../SpellPicture';
import { compareLabels } from '../../../lib/ui/collate';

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
}

type LevelFilter = number | 'all';

/** Full spell text for the detail drawer. */
export function SpellDetails({ spell, labels, dictionary, caster }: { spell: ContentEntry<'spell'>; labels: RulesLabels; dictionary: TranslationDictionary; caster?: Parameters<typeof spellEffectFacts>[2] }) {
  const t = dictionary.characterWizard.spellPicker;
  const data = spell.data;
  const components = data.components.join(', ') + (data.material ? ` (${labels.text(data.material)})` : '');
  const facts: Array<[string, string]> = [
    [t.castingTime, labels.text(data.castingTime)],
    [t.range, labels.text(data.range)],
    [t.duration, labels.text(data.duration)],
    ...spellEffectFacts(spell, dictionary, caster),
  ];
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))] gap-3">
        {facts.map(([term, value]) => (
          <div key={term} className="rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2">
            <dt className="text-2xs uppercase tracking-wide text-fg-muted">{term}</dt>
            <dd className="text-xs font-semibold text-fg">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="text-2xs text-fg-muted">{formatMessage(t.components, { components })}</p>
      <RulesText text={labels.text(spell.description)} />
      <EntryNotice dictionary={dictionary} entry={spell} />
    </div>
  );
}

export default function SpellPicker({ slot, picks, onChange, content, labels, dictionary, takenBy, kept }: SpellPickerProps) {
  const t = dictionary.characterWizard.spellPicker;
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<LevelFilter>('all');
  const [detailRef, setDetailRef] = useState<string | null>(null);

  const spells = useMemo(
    () =>
      (slot.options ?? [])
        .map((ref) => content.get('spell', ref))
        .filter((spell): spell is ContentEntry<'spell'> => spell !== null)
        .sort((a, b) => a.data.level - b.data.level || compareLabels(labels.text(a.name), labels.text(b.name))),
    [slot.options, content, labels],
  );
  const levels = useMemo(() => [...new Set(spells.map((spell) => spell.data.level))], [spells]);
  const needle = query.trim().toLocaleLowerCase();
  // The wizard's step search narrows the list too (names in every language)
  const stepFilter = useWizardFilter();
  const visible = spells.filter(
    (spell) =>
      (level === 'all' || spell.data.level === level) &&
      (!needle || labels.text(spell.name).toLocaleLowerCase().includes(needle)) &&
      stepFilter.matches(Object.values(spell.name)),
  );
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <SearchField
          label={t.search}
          value={query}
          onChange={setQuery}
          placeholder={t.searchPlaceholder}
          clearLabel={dictionary.ui.clearSearch}
          className="sm:flex-1"
        />
        {levels.length > 1 && (
          <SegmentedControl<LevelFilter>
            label={dictionary.rules.choiceKinds.spell}
            value={level}
            onChange={setLevel}
            options={[{ value: 'all', label: t.allLevels }, ...levels.map((value) => ({ value, label: value === 0 ? dictionary.rules.cantrip : String(value) }))]}
          />
        )}
      </div>
      {visible.length === 0 ? (
        <p className="text-xs text-fg-muted">{t.noResults}</p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2" aria-label={labels.slotTitle(slot)}>
          {visible.map((spell) => {
            const checked = picks.includes(spell.ref);
            const takenReason = takenBy?.get(spell.ref);
            const isLocked = takenReason !== undefined && !checked;
            const fixed = checked && (kept?.has(spell.ref) ?? false);
            const data = spell.data;
            const flags = [data.concentration ? t.concentration : null, data.ritual ? t.ritual : null].filter(Boolean);
            return (
              <li key={spell.ref} className="space-y-1.5">
                <OptionCard
                  role={slot.count === 1 ? 'radio' : 'checkbox'}
                  title={labels.text(spell.name)}
                  origin={labels.origin(spell.ref)}
                  checked={checked}
                  disabled={fixed || isLocked || (!checked && full && slot.count !== 1)}
                  hint={fixed ? dictionary.characterWizard.choices.kept : takenReason && checked ? formatMessage(dictionary.characterWizard.choices.takenConflict, { reason: takenReason }) : (takenReason ?? (spell.requiresApproval ? dictionary.characterWizard.choices.needsApproval : undefined))}
                  hintTone={takenReason && checked ? 'warning' : 'muted'}
                  badge={spellLevelLabel(data.level, dictionary)}
                  description={[labels.text(data.castingTime), labels.text(data.range), labels.text(data.duration)].join(' · ')}
                  onSelect={() => toggle(spell.ref)}
                >
                  <span className="block text-2xs text-fg-faint">
                    {[dictionary.rules.spellSchools[data.school], ...flags].join(' · ')}
                  </span>
                </OptionCard>
                <button type="button" className="realm-details-link" onClick={() => setDetailRef(spell.ref)}>
                  <Icon name="info" />
                  {dictionary.ui.details}
                </button>
              </li>
            );
          })}
        </ul>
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
