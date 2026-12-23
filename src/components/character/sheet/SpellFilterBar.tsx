/**
 * Search, level, school, property chips and sort for spells (spellbook tab
 * and prepare panel). `compact` leaves the property chips out.
 */
import SearchField from '../../base/SearchField';
import SelectField from '../../base/SelectField';
import Button from '../../base/Button';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import { SPELL_SCHOOLS } from '../../../lib/srd/schema';
import { SPELL_FLAGS, SPELL_SORTS, emptySpellFilter, filterActive, type SpellFilter, type SpellFlag } from './spellFilters';
import '../../../styles/play.css';

interface SpellFilterBarProps {
  filter: SpellFilter;
  onChange: (filter: SpellFilter) => void;
  dictionary: TranslationDictionary;
  /** Spell levels on offer (0 = cantrips) */
  levels: readonly number[];
  flags?: readonly SpellFlag[];
  compact?: boolean;
}

export default function SpellFilterBar({ filter, onChange, dictionary, levels, flags = SPELL_FLAGS, compact = false }: SpellFilterBarProps) {
  const t = dictionary.characters.spellbook;
  const f = t.filters;
  const toggle = (flag: SpellFlag) => onChange({ ...filter, flags: filter.flags.includes(flag) ? filter.flags.filter((other) => other !== flag) : [...filter.flags, flag] });
  return (
    <div className="space-y-3" role="group" aria-label={f.label}>
      <div className={`grid gap-3 ${compact ? 'grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        <SearchField
          label={t.search}
          value={filter.query}
          onChange={(query) => onChange({ ...filter, query })}
          clearLabel={dictionary.ui.clearSearch}
          className={compact ? 'col-span-2' : undefined}
        />
        <SelectField
          label={f.level}
          value={filter.level}
          options={[{ value: 'all' as const, label: f.allLevels }, ...levels.map((level) => ({ value: `${level}` as `${number}`, label: level === 0 ? dictionary.characters.view.cantrips : `${level}` }))]}
          onChange={(level) => onChange({ ...filter, level })}
        />
        <SelectField
          label={f.school}
          value={filter.school}
          options={[{ value: 'all' as const, label: f.allSchools }, ...SPELL_SCHOOLS.map((school) => ({ value: school, label: dictionary.rules.spellSchools[school] }))]}
          onChange={(school) => onChange({ ...filter, school })}
        />
        <SelectField
          label={f.sort}
          value={filter.sort}
          options={SPELL_SORTS.map((sort) => ({ value: sort, label: f.sorts[sort] }))}
          onChange={(sort) => onChange({ ...filter, sort })}
          className={compact ? 'col-span-2' : undefined}
        />
      </div>
      {!compact && (
        <div className="flex flex-wrap items-center gap-2">
          {flags.map((flag) => (
            <button key={flag} type="button" className="realm-filter-chip" aria-pressed={filter.flags.includes(flag)} onClick={() => toggle(flag)}>
              {f.flags[flag]}
            </button>
          ))}
          {filterActive(filter) && (
            <Button variant="ghost" size="sm" icon="rotate-ccw" onClick={() => onChange({ ...emptySpellFilter(), sort: filter.sort })}>
              {f.reset}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
