/**
 * Finding spells (spellbook tab and "Prepare spells"): a search, the levels as
 * words below it and, behind "Filter", school, order and properties.
 */
import { useId, useState } from 'react';
import SearchField from '../../base/SearchField';
import SelectField from '../../base/SelectField';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/spellbook';
import { SPELL_SCHOOLS } from '../../../lib/srd/schema';
import { formatMessage } from '../../../lib/ui/format';
import { SPELL_FLAGS, SPELL_SORTS, emptySpellFilter, filterActive, type SpellFilter, type SpellFlag } from './spellFilters';
import '../../../styles/sheet.css';

interface SpellFilterBarProps {
  filter: SpellFilter;
  onChange: (filter: SpellFilter) => void;
  dictionary: TranslationDictionary;
  /** Spell levels on offer (0 = cantrips) */
  levels: readonly number[];
  flags?: readonly SpellFlag[];
}

export default function SpellFilterBar({ filter, onChange, dictionary, levels, flags = SPELL_FLAGS }: SpellFilterBarProps) {
  const t = dictionary.spellbook;
  const f = t.filters;
  const more = useId();
  const [open, setOpen] = useState(false);
  const toggle = (flag: SpellFlag) => onChange({ ...filter, flags: filter.flags.includes(flag) ? filter.flags.filter((other) => other !== flag) : [...filter.flags, flag] });
  const set = filter.flags.length + (filter.school === 'all' ? 0 : 1);
  const word = (key: string, label: string, pressed: boolean, onClick: () => void) => (
    <button key={key} type="button" className={`realm-sheet-word${pressed ? ' realm-chosen' : ''}`} aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );
  return (
    <div className="space-y-1" role="group" aria-label={f.label}>
      <div className="flex items-center gap-2">
        <SearchField label={t.search} hideLabel placeholder={t.search} value={filter.query} onChange={(query) => onChange({ ...filter, query })} clearLabel={dictionary.ui.clearSearch} className="min-w-0 flex-1" />
        <Button size="sm" aria-expanded={open} aria-controls={more} onClick={() => setOpen(!open)}>
          {set > 0 ? formatMessage(f.moreSet, { count: set }) : f.more}
        </Button>
      </div>
      {levels.length > 1 && (
        <div className="flex flex-wrap gap-x-4">
          {word('all', f.all, filter.level === 'all', () => onChange({ ...filter, level: 'all' }))}
          {levels.map((level) =>
            word(`${level}`, level === 0 ? dictionary.characters.view.cantrips : formatMessage(dictionary.rules.spellLevel, { level }), filter.level === `${level}`, () => onChange({ ...filter, level: `${level}` })),
          )}
        </div>
      )}
      <div id={more} hidden={!open} className="space-y-2 pt-1">
        <div className="grid grid-cols-2 gap-3">
          <SelectField
            label={f.school}
            value={filter.school}
            options={[{ value: 'all' as const, label: f.allSchools }, ...SPELL_SCHOOLS.map((school) => ({ value: school, label: dictionary.rules.spellSchools[school] }))]}
            onChange={(school) => onChange({ ...filter, school })}
          />
          <SelectField label={f.sort} value={filter.sort} options={SPELL_SORTS.map((sort) => ({ value: sort, label: f.sorts[sort] }))} onChange={(sort) => onChange({ ...filter, sort })} />
        </div>
        <div className="flex flex-wrap gap-x-4">{flags.map((flag) => word(flag, f.flags[flag], filter.flags.includes(flag), () => toggle(flag)))}</div>
      </div>
      {filterActive(filter) && (
        <Button size="sm" icon="rotate-ccw" onClick={() => onChange({ ...emptySpellFilter(), sort: filter.sort })}>
          {f.reset}
        </Button>
      )}
    </div>
  );
}
