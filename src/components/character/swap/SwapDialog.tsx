/**
 * The window where prepared spells and other choices of a rest are swapped:
 * after a rest (RestChoicesPanel.tsx) and as "Prepare spells"
 * (SpellbookTab.tsx). It shows what the character has; a press on it chooses
 * what comes instead. Every finished swap counts at once.
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { changedAtRest } from '../../../lib/rules/srd521/restChoices';
import { takenOptions } from '../../../lib/rules/srd521/sources';
import { allowsPicks, heldBeside, replacePick, swapCount, swapPlaces, takeBack, type SwapPlace } from '../../../lib/rules/srd521/swapping';
import type { ChoiceSlot } from '../../../lib/rules/srd521/types';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characterWizard';
import '../../../i18n/parts/swaps';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import { ChoiceHead } from '../wizard/choice';
import { filterOptions, inOrder, isSpellSlot, NO_FILTER, standsByLevel, SwapDetails, useSpellSlots, useSwapOptions, type SwapContext, type SwapOption } from './options';
import { BringNote, FreeRow, LevelRows, SlotNotes, SwapCount, SwapFilters, SwapFrame, SwapList, SwapRow, type SwapLevels, type SwapQuestion } from './SwapParts';
import '../../../styles/swap.css';

export interface SwapSection {
  slot: ChoiceSlot;
  title: string;
  /** What counts now */
  picks: readonly string[];
  /** What counted before the rest, or when the window opened */
  start: readonly string[];
  /** Swaps the rules allow since then, null = any number */
  limit: number | null;
  /** The window can't say how many swaps are left: it opened without a rest */
  unsaid?: boolean;
  /** The choices of the sheet, where changes of earlier rests differ from them */
  onSheet?: readonly string[];
  /** Always prepared spells: shown, never counted */
  always?: readonly string[];
}

/** What a press asked for: something instead of `value`, null for a free place */
export interface SwapAsk {
  slot: string;
  value: string | null;
}

/** A spell that waits for a place: the next press on a pick makes room for it */
export interface SwapBring {
  slot: string;
  value: string;
}

interface SwapDialogProps {
  title: string;
  sections: readonly SwapSection[];
  /** The window opens with this question */
  ask?: SwapAsk | null;
  /** The window opens with a spell that has no place yet, and asks which one goes for it */
  bring?: SwapBring | null;
  /** Name of the main button before and after changes */
  buttons: { goOn: string; done: string };
  hint?: string;
  onDone: () => void;
  /** Closes the window only */
  onHide: () => void;
  /** Chosen: the picks of these slots from now on */
  onPicks: (picks: readonly (readonly [slot: string, picks: readonly string[]])[]) => void;
  /** Said once everything is taken back */
  resetDone?: string;
  context: SwapContext;
}

export default function SwapDialog({ title, sections, ask = null, bring = null, buttons, hint, onDone, onHide, onPicks, resetDone, context }: SwapDialogProps) {
  const { dictionary } = context;
  const t = dictionary.swaps;
  const optionsOf = useSwapOptions(context);
  const spellSlots = useSpellSlots(context.resolved, context.content);
  const levelsOf = ({ slot, picks }: SwapSection): SwapLevels | undefined => (standsByLevel(slot) ? { slots: spellSlots, highest: spellSlots.highest[slot.id], chosen: optionsOf(slot, picks).map(({ level }) => level) } : undefined);
  const [asked, setAsked] = useState<SwapAsk | null>(null);
  // Only once the window stands: on phones the choice is a drawer and would open behind it
  useEffect(() => setAsked(ask), [ask]);
  const [brought, setBrought] = useState<SwapBring | null>(bring);
  const foot = useRef<HTMLDivElement>(null);
  const taken = useMemo(() => takenOptions(context.resolved, context.content), [context.resolved, context.content]);
  const [detail, setDetail] = useState<{ slot: ChoiceSlot; value: string } | null>(null);
  const changed = changedAtRest(new Map(sections.map(({ slot, start }) => [slot.id, start])), sections);

  // Choices of earlier rests differ from the sheet: they go back together, where the rules allow that many swaps
  const toSheet = sections.flatMap(({ slot, start, limit, onSheet }) => (onSheet && allowsPicks(start, onSheet, slot.count, limit) ? [[slot.id, onSheet] as const] : []));

  const questionOf = ({ slot, value }: SwapAsk): SwapQuestion | null => {
    const section = sections.find((entry) => entry.slot.id === slot);
    // Changed meanwhile elsewhere: the question is over
    if (!section || (value === null ? section.picks.length >= section.slot.count : !section.picks.includes(value))) return null;
    const { slot: of, picks, start, limit, always = [] } = section;
    /** Had through something else: choosing it here would waste the place */
    const heldOf = (option: string): string | null => {
      const source = heldBeside(taken, of, option, sections);
      if (source) return source === 'beside' ? t.have : context.labels.takenSource(source, context.resolved);
      return always.includes(option) ? dictionary.characterWizard.choices.takenAlwaysPrepared : null;
    };
    const lockedOf = (values: readonly string[], reasonOf: (option: string) => string | null) =>
      new Map(values.flatMap((option) => { const reason = reasonOf(option); return reason ? [[option, reason] as const] : []; }));
    const choose = (next: string[]) => {
      onPicks([[slot, next]]);
      setAsked(null);
    };
    if (value === null) {
      const options = inOrder(of, optionsOf(of, of.options ?? []));
      return { slot: of, known: null, options, levels: levelsOf(section), locked: lockedOf(of.options ?? [], (option) => (picks.includes(option) ? t.have : heldOf(option))), onChoose: (option) => choose([...picks, option]) };
    }
    const [known] = optionsOf(of, [value]);
    const place = swapPlaces(start, picks).find((entry) => entry.value === value);
    const others = (of.options ?? []).filter((option) => option !== value && option !== place?.before);
    const reasonOf = (option: string): string | null => (picks.includes(option) ? t.have : heldOf(option) ?? (allowsPicks(start, replacePick(picks, value, option), of.count, limit) ? null : t.limitReached));
    return {
      slot: of,
      // A swapped place names what stood there before
      known: place?.before ? optionsOf(of, [place.before])[0] : known,
      options: inOrder(of, optionsOf(of, place?.before ? [value, ...others] : others)),
      locked: lockedOf(others, reasonOf),
      levels: levelsOf(section),
      chosen: place?.before ? value : undefined,
      onChoose: (option) => choose(option === value ? [...picks] : replacePick(picks, value, option)),
    };
  };

  /** The button that was pressed goes with what it took back: the main one takes the focus */
  const takeBackTo = (picks: readonly (readonly [string, readonly string[]])[]) => {
    setAsked(null);
    setBrought(null);
    onPicks(picks);
    foot.current?.querySelector('button')?.focus();
  };

  return (
    <Dialog
      open
      keepsInput
      size="wide"
      title={title}
      onClose={onHide}
      closeLabel={dictionary.ui.close}
      footer={
        <div ref={foot} className="realm-swap-foot">
          <Button variant="primary" onClick={onDone}>
            {changed ? buttons.done : buttons.goOn}
          </Button>
          {changed && (
            <Button
              icon="rotate-ccw"
              onClick={() => {
                takeBackTo(sections.map(({ slot, start }) => [slot.id, start]));
                if (resetDone) showToast(resetDone);
              }}
            >
              {t.reset}
            </Button>
          )}
          {toSheet.length > 0 && (
            <Button onClick={() => takeBackTo(toSheet)}>{t.toSheet}</Button>
          )}
        </div>
      }
    >
      <SwapFrame question={asked && questionOf(asked)} onClose={() => (detail ? setDetail(null) : setAsked(null))} onInfo={(slot, value) => setDetail({ slot, value })} dictionary={dictionary}>
        {() => (
          <div className="space-y-8">
            {sections.map((section) => (
              <Section key={section.slot.id} section={section} levels={levelsOf(section)} alone={sections.length === 1} optionsOf={optionsOf} asked={asked?.slot === section.slot.id ? asked : null} bring={brought?.slot === section.slot.id ? brought.value : null} onAsk={setAsked} onPicks={(picks) => { setBrought(null); onPicks([[section.slot.id, picks]]); }} onInfo={(value) => setDetail({ slot: section.slot, value })} context={context} />
            ))}
            {hint && <p className="text-xs text-fg-secondary">{hint}</p>}
          </div>
        )}
      </SwapFrame>
      {detail && <SwapDetails {...detail} context={context} onClose={() => setDetail(null)} />}
    </Dialog>
  );
}

/** From so many on the own list has the search and the filters too */
const SEARCH_FROM = 11;

interface SectionProps {
  section: SwapSection;
  /** Leveled spells stand by level */
  levels?: SwapLevels;
  /** The only one of the window: the window's title says what it is */
  alone: boolean;
  optionsOf: ReturnType<typeof useSwapOptions>;
  asked: SwapAsk | null;
  /** What waits for the place of the next pick that is pressed */
  bring: string | null;
  onAsk: (ask: SwapAsk) => void;
  onPicks: (picks: string[]) => void;
  onInfo: (value: string) => void;
  context: SwapContext;
}

function Section({ section, levels, alone, optionsOf, asked, bring, onAsk, onPicks, onInfo, context }: SectionProps) {
  const { slot, title, picks, start, limit, unsaid, always = [] } = section;
  const { content, dictionary } = context;
  const t = dictionary.swaps;
  const { spellPicker, choices } = dictionary.characterWizard;
  const headId = useId();
  const [filter, setFilter] = useState(NO_FILTER);

  const spells = slot.kind === 'spell';
  const of = isSpellSlot(slot) ? 'spell' : 'other';
  const places = swapPlaces(start, picks);
  const used = swapCount(start, picks);
  const free = slot.count - picks.length;
  const infoOf = (option: SwapOption) => (option.info ? { label: formatMessage(choices.detailsOf, { name: option.name }), onOpen: () => onInfo(option.value) } : undefined);

  // A swap stays where the pick stood that went
  const order = inOrder(slot, optionsOf(slot, places.map(({ value, before }) => before ?? value))).map(({ value }) => value);
  const rank = ({ value, before }: SwapPlace) => order.indexOf(before ?? value);
  const own = [...places].sort((a, b) => rank(a) - rank(b)).map((place) => ({ ...optionsOf(slot, [place.value])[0], place }));
  const fixed = inOrder(slot, optionsOf(slot, always.filter((value) => !picks.includes(value) && content.get('spell', value)?.data.level)));
  const [coming] = bring ? optionsOf(slot, [bring]) : [];
  const long = own.length + fixed.length >= SEARCH_FROM;
  const shown = long ? filterOptions(own, filter) : own;
  const shownFixed = long ? filterOptions(fixed, filter) : fixed;

  const row = ({ place, ...option }: (typeof own)[number]): ReactNode => {
    const { value, before, added } = place;
    const changed = before !== null || added;
    const old = before === null ? null : optionsOf(slot, [before])[0].name;
    // A place that was swapped can always be chosen anew: that is no further swap
    const open = changed || limit === null || used < limit;
    return (
      <SwapRow
        key={before ?? value}
        option={option}
        line={changed ? <span className="realm-swap-lead">{old === null ? t.added : formatMessage(t.insteadShort, { name: old })}</span> : option.line}
        marked={changed || asked?.value === value}
        action={coming ? { label: formatMessage(t.bringOf, { add: coming.name, remove: option.name }), icon: 'swap', onSelect: () => onPicks(replacePick(picks, value, coming.value)) } : open ? { label: old === null ? formatMessage(t.swapOf, { name: option.name }) : formatMessage(t.changeOf, { add: option.name, remove: old }), icon: 'swap', onSelect: () => onAsk({ slot: slot.id, value }) } : undefined}
        undo={changed ? { text: t.undo, label: old === null ? formatMessage(t.undoAdded, { name: option.name }) : formatMessage(t.undoOf, { add: option.name, remove: old }), onUndo: () => onPicks(takeBack(picks, place)) } : undefined}
        info={infoOf(option)}
      />
    );
  };

  const fixedRow = (option: SwapOption) => <SwapRow key={option.value} option={option} locked={t.always} info={infoOf(option)} />;

  const counted = free > 0 ? formatMessage(t.countOf, { count: picks.length, max: slot.count }) : formatMessage(t.count, { count: picks.length });
  const count = !(unsaid && used === 0) && <SwapCount used={used} limit={limit} short={!alone || !spells} dictionary={dictionary} />;

  return (
    <section aria-labelledby={headId} className="space-y-3">
      {alone && spells ? (
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <h3 id={headId} className="text-sm font-bold text-fg">
            {counted}
          </h3>
          {count}
        </div>
      ) : (
        <ChoiceHead id={headId} title={title} hint={spells && free > 0 ? counted : undefined}>
          {count}
        </ChoiceHead>
      )}
      {coming && <BringNote option={coming} dictionary={dictionary} />}
      {levels && <SlotNotes slots={levels.slots} dictionary={dictionary} />}
      {long && <SwapFilters slot={slot} options={[...own, ...fixed]} filter={filter} onChange={setFilter} dictionary={dictionary} />}
      {long && shown.length + shownFixed.length === 0 && <p className="text-sm text-fg-secondary">{spells ? spellPicker.noResults : t.none}</p>}
      {(shown.length + shownFixed.length > 0 || free > 0) && (
        <SwapList label={title}>
          {levels ? (
            <LevelRows
              options={[...shown, ...shownFixed.map((option) => ({ ...option, place: null }))]}
              levels={levels}
              // A search shows what it finds, not what is missing
              gaps={shown.length + shownFixed.length === own.length + fixed.length}
              row={({ place, ...option }) => (place ? row({ place, ...option }) : fixedRow(option))}
              dictionary={dictionary}
            />
          ) : (
            shown.map(row)
          )}
          {free > 0 && <FreeRow name={free === 1 ? t.free[of].one : formatMessage(t.free[of].some, { count: free })} text={t.fill[of]} marked={asked !== null && asked.value === null} onSelect={() => onAsk({ slot: slot.id, value: null })} />}
        </SwapList>
      )}
    </section>
  );
}
