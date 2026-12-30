/**
 * The choice in the fight's action panel (plan 20261229_plan_fight_field.md):
 * categories on top, in each what fits now, what comes later and what is
 * there to read up; empty groups stay out. The search looks through every
 * category at once. What an entry does stands in EncounterAttacks.tsx.
 */
import { Fragment, useState, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import { freeCosts, type FieldGroup, type FieldTurn } from '../../lib/encounters/fieldGroups';
import { textsMatch } from '../../lib/sheetSearch/search';
import { formatMessage } from '../../lib/ui/format';
import BottomSearch from '../base/BottomSearch';
import Button from '../base/Button';
import Icon, { type IconName } from '../base/Icon';
import type { FieldCategory } from './actionPanel';
import '../../styles/fight.css';

export interface FieldEntry {
  key: string;
  category: FieldCategory;
  group: FieldGroup;
  /** What the search finds it by */
  words: readonly string[];
  node: ReactNode;
  /** Spells: their level, for the level filter */
  level?: number;
  /** Takes the whole row */
  wide?: true;
}

/** A spell level of the filter; without slots known here only its name shows */
export interface FieldLevel {
  level: number;
  slots?: { left: number; max: number };
}

interface ActionFieldProps {
  dictionary: TranslationDictionary;
  lang: string;
  isDm: boolean;
  categories: readonly FieldCategory[];
  category: FieldCategory;
  onCategory: (category: FieldCategory) => void;
  query: string;
  onQuery: (query: string) => void;
  entries: readonly FieldEntry[];
  turn: FieldTurn;
  levels: readonly FieldLevel[];
  /** The spell being concentrated on, as a sentence */
  concentration: string | null;
  /** Said above a category's entries */
  notice?: Partial<Record<FieldCategory, ReactNode>>;
  /** Below a category's entries, never while searching */
  foot?: Partial<Record<FieldCategory, ReactNode>>;
  /** The checks that fit the search; null without a sheet */
  checks: ReactNode;
  /** "Read up", already for this category and search */
  reading: ReactNode;
}

const ICONS: Record<FieldCategory, IconName> = { attacks: 'swords', spells: 'wand', actions: 'zap', checks: 'dices' };
/** So many spells stand open before the rest waits behind a button, once there are more than SHOW_ALL_FROM */
const FIRST_SPELLS = 6;
const SHOW_ALL_FROM = 8;

export default function ActionField({ dictionary, lang, isDm, categories, category, onCategory, query, onQuery, entries, turn, levels, concentration, notice, foot, checks, reading }: ActionFieldProps) {
  const t = dictionary.fightField;
  const { economy } = dictionary.encounters.attack;
  const [level, setLevel] = useState<number | null>(null);
  const [all, setAll] = useState(false);
  const searching = query.trim() !== '';
  const picked = level !== null && levels.some((entry) => entry.level === level) ? level : null;
  const spellCount = entries.filter((entry) => entry.category === 'spells').length;

  const nowNote = turn.own ? new Intl.ListFormat(lang, { type: 'disjunction' }).format(freeCosts(turn).map((cost) => economy[cost])) : t.nowReaction;
  const laterNote = turn.own ? t.laterOwn : isDm ? t.laterDm : t.laterOff;
  const grid = (list: readonly FieldEntry[]) => (
    <div className="grid gap-2 @xl:grid-cols-2">
      {list.map((entry) => (
        <div key={entry.key} className={entry.wide ? 'grid min-w-0 @xl:col-span-2' : 'grid min-w-0'}>
          {entry.node}
        </div>
      ))}
    </div>
  );
  const group = (which: FieldGroup, list: readonly FieldEntry[], more?: ReactNode) =>
    list.length === 0 ? null : (
      <section className="space-y-2" aria-label={which === 'now' ? t.now : t.later}>
        <h4 className="realm-field-heading" data-group={which}>
          <Icon name={which === 'now' ? 'circle-play' : 'hourglass'} />
          {which === 'now' ? t.now : t.later}
          <span>{which === 'now' ? nowNote : laterNote}</span>
        </h4>
        {grid(list)}
        {more}
      </section>
    );

  const own = entries.filter((entry) => entry.category === category && (category !== 'spells' || picked === null || entry.level === picked));
  /** Many spells: the first ones stand open, the rest behind one button */
  const cut = (list: readonly FieldEntry[]) => category === 'spells' && picked === null && !all && list.length > SHOW_ALL_FROM;
  const groups = (['now', 'later'] as const).map((which) => {
    const list = own.filter((entry) => entry.group === which);
    const long = category === 'spells' && picked === null && list.length > SHOW_ALL_FROM;
    return (
      <Fragment key={which}>
        {group(
          which,
          cut(list) ? list.slice(0, FIRST_SPELLS) : list,
          long && (
            <Button variant="secondary" fullWidth className="justify-center" icon={all ? 'chevron-up' : 'chevron-down'} aria-expanded={all} title={t.showAllHint} onClick={() => setAll(!all)}>
              {all ? t.showLess : formatMessage(t.showAll, { count: list.length })}
            </Button>
          ),
        )}
      </Fragment>
    );
  });
  const found = searching ? entries.filter((entry) => textsMatch(query, entry.words)) : [];

  return (
    <div className="realm-bottom-search-host" data-searching={searching}>
      <div className="realm-field-categories" role="group" aria-label={t.categories.label}>
        {categories.map((entry) => (
          <button
            key={entry}
            type="button"
            className="realm-field-category"
            aria-pressed={!searching && entry === category}
            onClick={() => {
              onQuery('');
              onCategory(entry);
            }}
          >
            <Icon name={ICONS[entry]} />
            <span>{t.categories[entry]}</span>
          </button>
        ))}
      </div>
      <BottomSearch label={t.search} value={query} onChange={onQuery} clearLabel={t.searchClear} />

      {searching ? (
        <>
          {categories.map((entry) => {
            const list = found.filter((item) => item.category === entry);
            return list.length === 0 ? null : (
              <section key={entry} className="space-y-2" aria-label={t.categories[entry]}>
                <h4 className="realm-field-heading">
                  <Icon name={ICONS[entry]} />
                  {t.categories[entry]}
                </h4>
                {grid(list)}
              </section>
            );
          })}
          {checks}
          {reading}
        </>
      ) : (
        <>
          {notice?.[category]}
          {category === 'spells' && levels.length > 1 && (
            <div className="realm-field-levels" role="group" aria-label={t.levels.label}>
              <button type="button" className="realm-field-level" aria-pressed={picked === null} onClick={() => setLevel(null)}>
                <span>{t.levels.all}</span>
                <span className="text-fg-muted">{spellCount}</span>
              </button>
              {levels.map(({ level: value, slots }) => (
                <button key={value} type="button" className="realm-field-level" aria-pressed={picked === value} onClick={() => setLevel(picked === value ? null : value)}>
                  <span>{value === 0 ? t.levels.cantrips : formatMessage(t.levels.level, { level: value })}</span>
                  {value === 0 ? (
                    <span className="text-fg-muted">{t.levels.unlimited}</span>
                  ) : (
                    slots && (
                      <span className="realm-slot-dots">
                        <span className="sr-only">{formatMessage(t.levels.slots, slots)}</span>
                        {Array.from({ length: slots.max }, (_, index) => (
                          <i key={index} aria-hidden="true" data-left={index < slots.left} />
                        ))}
                      </span>
                    )
                  )}
                </button>
              ))}
            </div>
          )}
          {category === 'spells' && concentration && (
            <p className="flex items-start gap-2 text-sm text-fg-secondary">
              <Icon name="sparkles" className="mt-0.5 shrink-0 text-gold" />
              {concentration}
            </p>
          )}
          {category === 'checks' ? checks : groups}
          {foot?.[category]}
          {reading}
        </>
      )}
    </div>
  );
}
