/**
 * SpellPicker: chooses spells for a cantrip or spell slot. Filters by name
 * and spell level, shows casting time, range, duration and flags, and the
 * full spell text on demand. Spells a feature always prepares are shown as
 * locked instead of selectable.
 */
import { useMemo, useState } from 'react';
import OptionCard from '../../base/OptionCard';
import RulesText from '../../base/RulesText';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import { formatMessage } from '../../../lib/ui/format';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { ChoiceSlot, ContentEntry } from '../../../lib/rules/srd521/types';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesLabels } from '../labels';

interface SpellPickerProps {
  slot: ChoiceSlot;
  picks: string[];
  onChange: (picks: string[]) => void;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  /** Spells that are always prepared and can't be picked here */
  locked?: ReadonlySet<string>;
}

type LevelFilter = number | 'all';

export function spellLevelLabel(level: number, dictionary: TranslationDictionary): string {
  return level === 0 ? dictionary.rules.cantrip : formatMessage(dictionary.rules.spellLevel, { level });
}

export function SpellDetails({ spell, labels, dictionary }: { spell: ContentEntry<'spell'>; labels: RulesLabels; dictionary: TranslationDictionary }) {
  const t = dictionary.characterWizard;
  const data = spell.data;
  const components = data.components.join(', ') + (data.material ? ` (${labels.text(data.material)})` : '');
  return (
    <details className="group rounded-md border border-line-subtle bg-surface-sunken/40 px-3 py-2">
      <summary className="cursor-pointer text-2xs font-semibold text-fg-muted hover:text-fg">{t.choices.details}</summary>
      <div className="mt-2 space-y-2">
        <p className="text-2xs text-fg-muted">{formatMessage(t.spellPicker.components, { components })}</p>
        <RulesText text={labels.text(spell.description)} />
      </div>
    </details>
  );
}

export default function SpellPicker({ slot, picks, onChange, content, labels, dictionary, locked }: SpellPickerProps) {
  const t = dictionary.characterWizard.spellPicker;
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<LevelFilter>('all');

  const spells = useMemo(
    () =>
      (slot.options ?? [])
        .map((ref) => content.get('spell', ref))
        .filter((spell): spell is ContentEntry<'spell'> => spell !== null)
        .sort((a, b) => a.data.level - b.data.level || labels.text(a.name).localeCompare(labels.text(b.name))),
    [slot.options, content, labels],
  );
  const levels = useMemo(() => [...new Set(spells.map((spell) => spell.data.level))], [spells]);
  const needle = query.trim().toLocaleLowerCase();
  const visible = spells.filter(
    (spell) => (level === 'all' || spell.data.level === level) && (!needle || labels.text(spell.name).toLocaleLowerCase().includes(needle)),
  );
  const full = picks.length >= slot.count;

  const toggle = (ref: string) => {
    if (picks.includes(ref)) onChange(picks.filter((pick) => pick !== ref));
    else if (slot.count === 1) onChange([ref]);
    else if (!full) onChange([...picks, ref]);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <TextField label={t.search} value={query} onChange={setQuery} className="sm:flex-1" />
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
            const isLocked = locked?.has(spell.ref) ?? false;
            const data = spell.data;
            const flags = [data.concentration ? t.concentration : null, data.ritual ? t.ritual : null].filter(Boolean);
            return (
              <li key={spell.ref} className="space-y-1.5">
                <OptionCard
                  role={slot.count === 1 ? 'radio' : 'checkbox'}
                  title={labels.text(spell.name)}
                  checked={checked}
                  disabled={isLocked || (!checked && full && slot.count !== 1)}
                  activeLabel={isLocked ? t.alwaysPrepared : undefined}
                  badge={spellLevelLabel(data.level, dictionary)}
                  description={[labels.text(data.castingTime), labels.text(data.range), labels.text(data.duration)].join(' · ')}
                  onSelect={() => toggle(spell.ref)}
                >
                  <span className="block text-2xs text-fg-faint">
                    {[dictionary.rules.spellSchools[data.school], ...flags].join(' · ')}
                  </span>
                </OptionCard>
                <SpellDetails spell={spell} labels={labels} dictionary={dictionary} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
