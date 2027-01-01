/**
 * Swapping picks (level up, after a rest, "Prepare spells"): the player
 * presses what shall go and chooses what comes. Rows
 * with picture, name and one line; the choice opens beside the list where
 * there is room, otherwise from the bottom (redesign, drawing "stil-tauschen").
 * Nothing is stored before both sides are chosen.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/swaps';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import { compareLabels } from '../../../lib/ui/collate';
import { byLevel, type SpellSlots } from '../../../lib/rules/srd521/swapping';
import { formatMessage } from '../../../lib/ui/format';
import { useElementWide } from '../../../lib/ui/useElementWide';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Icon, { type IconName } from '../../base/Icon';
import { SPELL_SCHOOLS } from '../../../lib/srd/schema';
import { SCHOOL_ICONS } from '../schoolIcons';
import { spellLevelLabel } from '../SpellPicture';
import SearchField from '../../base/SearchField';
import { filterOptions, isSpellSlot, NO_FILTER, type SwapFilter, type SwapOption } from './options';
import SelectField from '../../base/SelectField';
import '../../../styles/choice.css';
import '../../../styles/swap.css';

/** From this width on the choice stands beside the list (rem) */
const BESIDE_REM = 44;
/** As many of a long list show at first; longer ones have a search */
export const FIRST = 8;
/** By level as many of each, so every level is in sight */
const FIRST_OF_LEVEL = 3;

/** A sentence whose name stands out: "Instead of **Fire Bolt**" */
function Named({ text, name }: { text: string; name: string }) {
  const [before, after = ''] = text.split('{name}');
  return (
    <>
      {before}
      <strong>{name}</strong>
      {after}
    </>
  );
}

/** How many swaps are left, or were made */
export function SwapCount({ used, limit, short, dictionary }: { used: number; limit: number | null; short?: boolean; dictionary: TranslationDictionary }) {
  const t = dictionary.swaps;
  const open = used === 0 || (limit !== null && used < limit);
  const left = limit === null ? null : limit - used;
  const text = open ? (left === null ? t.possible[short ? 'anyShort' : 'any'] : left === 1 ? t.possible.one : formatMessage(t.possible.some, { count: left })) : used === 1 && limit === 1 ? t.done.one : formatMessage(t.done.some, { count: used });
  return (
    <span className="realm-swap-count" data-done={!open || undefined} role="status">
      {text}
    </span>
  );
}

export const SwapList = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul aria-label={label} className="realm-surface realm-list-rule realm-choice-list realm-swap-list">
    {children}
  </ul>
);

/** What the heads of the levels say: the slots, and how many spells of each level are chosen now */
export interface SwapLevels {
  slots: SpellSlots;
  chosen: readonly number[];
  /** Highest level the class of this list may prepare */
  highest?: number;
}

/** Spells in a `SwapList`, by level: "Level 2", beside it "3 spell slots, 2 chosen" */
export function LevelRows<T extends SwapOption>({ options, levels, gaps, row, dictionary }: { options: readonly T[]; levels: SwapLevels; gaps: boolean; row: (option: T) => ReactNode; dictionary: TranslationDictionary }) {
  const t = dictionary.swaps;
  const { slots, chosen, highest = Infinity } = levels;
  return byLevel(options, gaps ? slots.shared : []).flatMap(({ level, options: spells }) => {
    const count = slots.shared[level - 1] ?? 0;
    const picked = chosen.filter((of) => of === level).length;
    // Slots of this level, but no spell of it may be prepared: no gap to fill. Next to always prepared ones the slots say enough
    const none = level <= highest ? t.chosen.none : spells.length === 0 && t.chosen.lower;
    return [
      <li key={`level-${level}`} className="realm-swap-level">
        <h4>{spellLevelLabel(level, dictionary)}</h4>
        <span>{[count > 0 && (count === 1 ? t.slots.one : formatMessage(t.slots.some, { count })), picked > 0 ? formatMessage(t.chosen.some, { count: picked }) : none].filter(Boolean).join(', ')}</span>
      </li>,
      ...spells.map((option) => row({ ...option, line: option.fact })),
    ];
  });
}

/** A Warlock casts every spell with the same few slots; several classes share the others */
export function SlotNotes({ slots: { pact, joint }, dictionary }: { slots: SpellSlots; dictionary: TranslationDictionary }) {
  const t = dictionary.swaps;
  return (
    <>
      {pact && <p className="text-xs text-fg-secondary">{formatMessage(pact.count === 1 ? t.pact.one : t.pact.some, { count: pact.count, level: pact.level })}</p>}
      {joint && <p className="text-xs text-fg-secondary">{pact ? t.joint.belowPact : t.joint.only}</p>}
    </>
  );
}

interface SwapRowProps {
  option: SwapOption;
  /** Instead of the usual line */
  line?: ReactNode;
  /** Swapped, or being swapped now: the golden stroke under the name */
  marked?: boolean;
  /** What the press does, for screen readers; without it the row only shows */
  action?: { label: string; onSelect: () => void; icon?: IconName };
  undo?: { label: string; text: string; onUndo: () => void };
  /** Why it can't be chosen: a lock at the end */
  locked?: string;
  info?: { label: string; onOpen: () => void };
}

export function SwapRow({ option, line = option.line, marked, action, undo, locked, info }: SwapRowProps) {
  const inner = (
    <>
      {option.picture && (
        <span className="realm-choice-row__picture" aria-hidden="true">
          {option.picture}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="realm-choice-row__name">{marked ? <span className="realm-chosen realm-swap-name">{option.name}</span> : option.name}</span>
        {option.origin && <span className="realm-choice-row__origin">{option.origin}</span>}
        {line && <span className="realm-choice-row__text">{line}</span>}
        {locked && <span className="realm-choice-row__hint">{locked}</span>}
      </span>
    </>
  );
  return (
    <li className="realm-choice-row" data-disabled={locked !== undefined || undefined}>
      {action ? (
        <button type="button" className="realm-choice-row__main" aria-label={action.label} onClick={action.onSelect}>
          {inner}
        </button>
      ) : (
        <div className="realm-choice-row__main realm-swap-still">{inner}</div>
      )}
      {undo ? (
        <Button size="sm" aria-label={undo.label} onClick={undo.onUndo}>
          {undo.text}
        </Button>
      ) : (
        info && <Button size="sm" icon="info" className="realm-choice-row__info" aria-label={info.label} onClick={info.onOpen} />
      )}
      {!undo && action?.icon && <Icon name={action.icon} className="realm-swap-sign" />}
      {locked && <Icon name="lock" className="realm-choice-row__lock" />}
    </li>
  );
}

const FreePlace = () => (
  <span className="realm-swap-free" aria-hidden="true">
    <Icon name="plus" />
  </span>
);

/** Places nothing stands in yet: a press fills one, without anything going */
export const FreeRow = ({ name, text, marked, onSelect }: { name: string; text: string; marked: boolean; onSelect: () => void }) => (
  <li className="realm-choice-row realm-swap-more">
    <button type="button" className="realm-choice-row__main" onClick={onSelect}>
      <FreePlace />
      <span className="min-w-0 flex-1">
        <span className="realm-choice-row__name">{marked ? <span className="realm-chosen realm-swap-name">{name}</span> : name}</span>
        <span className="realm-choice-row__text">{text}</span>
      </span>
    </button>
  </li>
);

/** A spell that has no place yet, and the question which one goes for it */
export const BringNote = ({ option, dictionary }: { option: SwapOption; dictionary: TranslationDictionary }) => (
  <p className="realm-swap-known" role="status">
    {option.picture && <span className="realm-choice-row__picture">{option.picture}</span>}
    <span>
      <Named text={dictionary.swaps.bring} name={option.name} />
    </span>
  </p>
);

/** The search and the filters of spells, the same for what the character has and for what may come */
export function SwapFilters({ slot, options, filter, onChange, dictionary }: { slot: ChoiceSlot; options: readonly SwapOption[]; filter: SwapFilter; onChange: (filter: SwapFilter) => void; dictionary: TranslationDictionary }) {
  const t = dictionary.swaps;
  const search = isSpellSlot(slot) ? dictionary.characterWizard.spellPicker.search : t.search;
  // Cantrips have no levels to choose from, other choices no schools either
  const levels = [...new Set(options.map(({ level }) => level))].sort((a, b) => a - b);
  const schools = SPELL_SCHOOLS.filter((school) => options.some((option) => option.school === school))
    .map((school) => ({ value: school as string, label: dictionary.rules.spellSchools[school], icon: SCHOOL_ICONS[school] }))
    .sort((a, b) => compareLabels(a.label, b.label));
  return (
    <div className="space-y-2">
      <SearchField label={search} hideLabel placeholder={search} value={filter.query} onChange={(query) => onChange({ ...filter, query })} clearLabel={dictionary.ui.clearSearch} />
      {(levels.length > 1 || schools.length > 1) && (
        <div className="realm-swap-filters">
          {levels.length > 1 && (
            <SelectField
              label={t.level}
              hideLabel
              value={filter.level}
              className={filter.level === 'all' ? undefined : 'realm-swap-set'}
              options={[{ value: 'all', label: t.allLevels }, ...levels.map((level) => ({ value: String(level), label: spellLevelLabel(level, dictionary) }))]}
              onChange={(level) => onChange({ ...filter, level })}
            />
          )}
          {schools.length > 1 && (
            <SelectField
              label={t.school}
              hideLabel
              value={filter.school}
              className={filter.school === 'all' ? undefined : 'realm-swap-set'}
              options={[{ value: 'all', label: t.allSchools }, ...schools]}
              onChange={(school) => onChange({ ...filter, school })}
            />
          )}
        </div>
      )}
    </div>
  );
}

/** What is being chosen: something new instead of `known` */
export interface SwapQuestion {
  slot: ChoiceSlot;
  /** Null: a free place is filled */
  known: SwapOption | null;
  options: readonly SwapOption[];
  /** Options that can't be chosen, with the reason */
  locked: ReadonlyMap<string, string>;
  /** Leveled spells stand by level */
  levels?: SwapLevels;
  /** Chosen before */
  chosen?: string;
  onChoose: (value: string) => void;
}

const titleOf = ({ slot }: SwapQuestion, { swaps: t }: TranslationDictionary): string =>
  slot.kind === 'cantrip' || slot.kind === 'spell' || slot.kind === 'feat' ? t.title[slot.kind] : slot.kind === 'weapon-mastery' ? t.title.weapon : t.title.other;

function SwapChoice({ question, onInfo, dictionary }: { question: SwapQuestion; onInfo: (value: string) => void; dictionary: TranslationDictionary }) {
  const t = dictionary.swaps;
  const { choices, spellPicker } = dictionary.characterWizard;
  const { slot, known, options, locked, levels, chosen, onChoose } = question;
  const [filter, setFilter] = useState(NO_FILTER);
  const [all, setAll] = useState(false);
  const spells = isSpellSlot(slot);
  const found = filterOptions(options, filter);
  // What can't be chosen stands at the end
  const sorted = [...found.filter(({ value }) => !locked.has(value)), ...found.filter(({ value }) => locked.has(value))];
  const first = () => (levels ? byLevel(sorted).flatMap((group) => group.options.slice(0, FIRST_OF_LEVEL)) : sorted.slice(0, FIRST));
  const shown = all || filter.query.trim() || filter.level !== 'all' || sorted.length <= FIRST + 2 ? sorted : first();
  const row = (option: SwapOption) => {
    const reason = locked.get(option.value);
    return (
      <SwapRow
        key={option.value}
        option={option}
        marked={option.value === chosen}
        locked={reason}
        action={reason === undefined ? { label: formatMessage(t.chooseOf, { name: option.name }), onSelect: () => onChoose(option.value) } : undefined}
        info={option.info ? { label: formatMessage(choices.detailsOf, { name: option.name }), onOpen: () => onInfo(option.value) } : undefined}
      />
    );
  };
  return (
    <div className="space-y-3">
      {known ? (
        <p className="realm-swap-known">
          {known.picture && <span className="realm-choice-row__picture">{known.picture}</span>}
          <span>
            <Named text={t.instead} name={known.name} />
          </span>
        </p>
      ) : (
        <p className="realm-swap-known">
          <FreePlace />
          <span>
            <Named text={t.forFree[spells ? 'spell' : 'other'].text} name={t.forFree[spells ? 'spell' : 'other'].place} />
          </span>
        </p>
      )}
      {(spells || options.length > FIRST) && <SwapFilters slot={slot} options={options} filter={filter} onChange={setFilter} dictionary={dictionary} />}
      {shown.length === 0 ? (
        <p className="text-sm text-fg-secondary">{spells ? spellPicker.noResults : t.none}</p>
      ) : (
        <SwapList label={titleOf(question, dictionary)}>
          {levels ? <LevelRows options={shown} levels={levels} gaps={false} row={row} dictionary={dictionary} /> : shown.map(row)}
        </SwapList>
      )}
      {shown.length < sorted.length && (
        <div className="text-center">
          <Button onClick={() => setAll(true)}>{formatMessage(spells ? spellPicker.showAll : t.showAll, { count: sorted.length })}</Button>
        </div>
      )}
    </div>
  );
}

interface SwapFrameProps {
  /** The list; `beside`: there is room for the choice next to it */
  children: (beside: boolean) => ReactNode;
  /** What is chosen now */
  question: SwapQuestion | null;
  onClose: () => void;
  onInfo: (slot: ChoiceSlot, value: string) => void;
  dictionary: TranslationDictionary;
}

/** The list and what is chosen for it: beside it, or in a panel from the bottom on narrow screens */
export function SwapFrame({ children, question, onClose, onInfo, dictionary }: SwapFrameProps) {
  const { ref, wide } = useElementWide(BESIDE_REM);
  const side = useRef<HTMLElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  const id = question ? `${question.slot.id}|${question.known?.value ?? ''}` : null;
  const beside = wide && id !== null;

  // With the choice beside it the list takes one column: the row that was pressed stays where it was
  const pressed = useRef<{ row: Element; top: number } | null>(null);
  useLayoutEffect(() => {
    const press = pressed.current;
    pressed.current = null;
    if (!beside) return;
    if (!press?.row.isConnected) {
      // Asked from outside: the row may lie further down
      ref.current?.querySelector('.realm-swap__list .realm-chosen')?.closest('li')?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      return;
    }
    let scroller = ref.current?.parentElement ?? null;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    (scroller ?? document.scrollingElement)?.scrollBy({ top: press.row.getBoundingClientRect().top - press.top, behavior: 'instant' });
  }, [beside, id, ref]);

  // Beside the list the choice takes the focus and gives it back, as the drawer does
  useEffect(() => {
    if (!beside) return;
    opener.current = document.activeElement;
    side.current?.focus({ preventScroll: true });
    const root = ref.current;
    return () => {
      // Whoever pressed something else meanwhile keeps the focus there
      const now = document.activeElement;
      if (now && now !== document.body && !(now instanceof HTMLDialogElement)) return;
      const back = opener.current;
      if (back instanceof HTMLElement && back.isConnected) back.focus();
      else root?.focus();
    };
  }, [beside, id, ref]);

  const closeOnEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    // The dialog around it stays open
    event.preventDefault();
    onClose();
  };

  const choice = question && <SwapChoice key={id} question={question} onInfo={(value) => onInfo(question.slot, value)} dictionary={dictionary} />;
  return (
    <div ref={ref} tabIndex={-1} className="realm-swap" data-beside={beside || undefined}>
      <div
        className="realm-swap__list"
        onClickCapture={(event) => {
          const row = event.target instanceof Element ? event.target.closest('li') : null;
          pressed.current = row && { row, top: row.getBoundingClientRect().top };
        }}
      >
        {children(wide)}
      </div>
      {question && wide && (
        // eslint-disable-next-line jsx-a11y-x/no-noninteractive-element-interactions -- Escape closes the choice from every control in it, its close button does the same
        <section
          onKeyDown={closeOnEscape}
          ref={side}
          tabIndex={-1}
          aria-labelledby={titleId}
          className="realm-swap__side"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 id={titleId} className="font-serif text-2xl leading-tight font-medium text-heading">
              {titleOf(question, dictionary)}
            </h3>
            <Button size="sm" icon="close" aria-label={dictionary.ui.close} onClick={onClose} />
          </div>
          {choice}
        </section>
      )}
      {question && !wide && (
        <DetailDrawer open title={titleOf(question, dictionary)} onClose={onClose} closeLabel={dictionary.ui.close}>
          {choice}
        </DetailDrawer>
      )}
    </div>
  );
}
