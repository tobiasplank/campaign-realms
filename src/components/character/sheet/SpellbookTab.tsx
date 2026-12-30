/**
 * "Spellbook" tab (only for spellcasters). A bar that stays in view while
 * scrolling: save DC and spell attack (once when every source shares them),
 * prepared spells against the limit, "Prepare spells" and "Copy spell", and
 * the spell slot rings. Below, filters and one card per spell, grouped from
 * cantrips to level 9 in "Prepared" (castable; always prepared spells sit
 * among the others with a mark) and, apart below, "Learned, not prepared"
 * (a Wizard's spellbook). Spells move between both with Prepare / Put back;
 * "Prepare spells" opens a side bar at the window's right edge that stays
 * open until closed (rest choices of the play state). Spells the player
 * marks with the star are favorites (play state): first in their level and
 * a filter of their own. The "i" of a card opens the
 * spell's details with where it comes from and what higher slots change.
 */
import SegmentRing from '../../play/SegmentRing';
import { StatCapsule } from '../../play/Vitals';
import { useCallback, useMemo, useState } from 'react';
import Button from '../../base/Button';
import SplitButton from '../../base/SplitButton';
import Icon from '../../base/Icon';
import DetailDrawer from '../../base/DetailDrawer';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/restChoices';
import '../../../i18n/parts/items';
import '../../../i18n/parts/openChoices';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterBuild, CharacterSheet } from '../../../lib/rules/srd521/types';
import { setFavoriteSpell, setRestChoice, setSpentPact, setSpentSlots, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { formatMessage } from '../../../lib/ui/format';
import { type PlayLabels } from '../../play/PlayPanel';
import { showToast } from '../../../lib/ui/toast';
import { summonSpellOf, type SummonSpell } from '../../../lib/play/summons';
import type { Roller } from '../../play/useRoller';
import SpellPicture, { spellSubtitle } from '../SpellPicture';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import CopySpell, { type SpellbookEdit } from './CopySpell';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { draftPicks, filledPicks, restOverride, restSwapSlots, withRestChoices, type PickDraft, type RestSwap } from '../../../lib/rules/srd521/restChoices';
import { castChoices, castOptions, castWayOf, castWith, castingStats, distinctStats, itemSpellGrants, optionFor, RITUAL_ORIGINS, preparedCounts, spellbookEntries, statsFor, type CastChoice, type SheetCast, type CastOption, type CastingStats, type SpellbookEntry } from '../../../lib/play/spellbook';
import { useSrdPictures } from '../../../lib/srd/useSrdPicture';
import { SpellCard } from './SpellCards';
import SpellDetailBody from './SpellDetailBody';
import SpellFilterBar from './SpellFilterBar';
import RepairSpellDialog from './RepairSpellDialog';
import { useRepairOffersContext } from '../useRepairOffers';
import { repairPowerOf, type RepairSpell } from '../../../lib/items/care';
import { useItemCareContext } from '../useItemCare';
import SpellPreparePanel, { type PrepareSlot } from './SpellPreparePanel';
import { compareSpells, emptySpellFilter, matchesSpell, type SpellFilter } from './spellFilters';
import styles from '../../../styles/spellbook.late.css?url';

export { styles };

export interface SpellbookTabProps {
  sheet: CharacterSheet;
  /** The approved build: prepared spells change as rest choices on top of it */
  build?: CharacterBuild | null;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  roller?: Roller;
  play?: { state: CharacterPlayState; limits: PlayLimits; onChange: (next: CharacterPlayState) => void };
  /** A spell that summons a creature was cast (opens the picker in the Companions tab) */
  onSummon?: (spell: SummonSpell) => void;
  /** The owner may copy spells into a spellbook */
  spellbookEdit?: SpellbookEdit;
  /** The campaign's rule: prepared spells change only in the choices after a rest; `open` leads there while the rest waits for an answer */
  restOnly?: { open: (() => void) | null } | null;
}

interface SlotRow {
  key: string;
  label: string;
  name: string;
  searchId: string;
  count: number;
  spent: number;
  onSpent: (spent: number) => void;
}

/** Rune glyphs cut into the slot stones, in turn */
const RUNES = [
  'M5.5 2.5V13.5M5.5 6L10.5 3.5M5.5 9L10.5 6.5',
  'M5.5 13.5V2.5L10.5 6V13.5',
  'M5.5 2.5V13.5M5.5 5L10 8L5.5 11',
  'M10.5 3L5.5 8L10.5 13',
  'M5.5 2.5V13.5M5.5 3.5L10 6.5M5.5 7.5L10 10.5',
];

/** Above this many slots a level shows as a ring with a typed number */
const STONE_LIMIT = 9;

/**
 * One slot level as a row of octagonal rune stones (phase F2): lit stones
 * are available. Clicking a lit stone spends one, clicking a dark one gets
 * one back.
 */
function SlotStones({ row, t, left }: { row: SlotRow; t: PlayLabels; left: string }) {
  const available = row.count - row.spent;
  return (
    <li className="realm-runes__row">
      <span className="realm-runes__label">
        {row.label}
        <SearchAlias id={row.searchId} />
      </span>
      {row.count > STONE_LIMIT ? (
        <SegmentRing name={row.name} count={row.count} spent={row.spent} onSpent={row.onSpent} t={t} />
      ) : (
        <span className="realm-runes__stones" role="group" aria-label={row.name}>
          {Array.from({ length: row.count }, (_, index) => {
            const lit = index < available;
            return (
              <button
                key={index}
                type="button"
                className="realm-rune"
                aria-pressed={lit}
                aria-label={formatMessage(t.slotPip, { name: row.name, index: index + 1, count: row.count })}
                onClick={() => row.onSpent(lit ? row.spent + 1 : row.spent - 1)}
              >
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d={RUNES[index % RUNES.length]} />
                </svg>
              </button>
            );
          })}
        </span>
      )}
      <span className="realm-runes__count">{left}</span>
    </li>
  );
}

function SpellSlots({ play, dictionary }: { play: NonNullable<SpellbookTabProps['play']>; dictionary: TranslationDictionary }) {
  const t = dictionary.characters.play;
  const { state, limits, onChange } = play;
  const visible = useSearchFilter();
  const rows: SlotRow[] = limits.slots.flatMap((count, index): SlotRow[] => {
    const level = index + 1;
    if (count <= 0 || !visible(searchId.slot(level))) return [];
    const name = formatMessage(t.slotLevel, { level });
    return [{ key: `slot-${level}`, label: name, name, searchId: searchId.slot(level), count, spent: state.spentSlots[index] ?? 0, onSpent: (spent) => onChange(setSpentSlots(state, limits, level, spent)) }];
  });
  if (limits.pact && limits.pact.count > 0 && visible(searchId.pact)) {
    rows.push({
      key: 'pact',
      label: formatMessage(t.slotShapePact, { level: limits.pact.level }),
      name: formatMessage(t.pactSlots, { level: limits.pact.level }),
      searchId: searchId.pact,
      count: limits.pact.count,
      spent: state.spentPact,
      onSpent: (spent) => onChange(setSpentPact(state, limits, spent)),
    });
  }
  if (rows.length === 0) return null;
  const leftValue = dictionary.characters.info.use.leftValue;
  return (
    <ul className="realm-runes" aria-label={dictionary.characters.sheet.spellSlots}>
      {rows.map((row) => (
        <SlotStones key={row.key} row={row} t={t} left={formatMessage(leftValue, { left: Math.max(0, row.count - row.spent), max: row.count })} />
      ))}
    </ul>
  );
}

export default function SpellbookTab({ sheet, build = null, content, labels, dictionary, lang, roller, play, onSummon, spellbookEdit, restOnly = null }: SpellbookTabProps) {
  const t = dictionary.characters.spellbook;
  const r = dictionary.restChoices.onlyAfterRest;
  const p = dictionary.characters.play;
  const shows = useSearchModule();
  const visible = useSearchFilter();
  // With the tab, not with the details: opening a spell asks for nothing ([SEC-1])
  useSrdPictures('spell');
  const [detailRef, setDetailRef] = useState<string | null>(null);
  const close = useCallback(() => setDetailRef(null), []);
  const [filter, setFilter] = useState<SpellFilter>(emptySpellFilter());
  const [panel, setPanel] = useState(false);
  // Repair dialog of a repair spell (Mending, campaign spells with a repair power); the sheet's item care does the repair (phases P4, R)
  const [repairing, setRepairing] = useState<{ spell: RepairSpell; entry: SpellbookEntry; option: CastOption | null } | null>(null);
  const care = useItemCareContext();
  const repairOffers = useRepairOffersContext();
  const repairSpellOf = (entry: SpellbookEntry): RepairSpell | null => {
    const power = repairPowerOf(entry.ref, content.get('spell', entry.ref)?.data);
    return power ? { ref: entry.ref, level: entry.level, power } : null;
  };
  // A leveled spell spends exactly the way the caster chose (still usable when the choice is made)
  const spendFor = (entry: SpellbookEntry, option: CastOption | null): (() => boolean) | undefined => {
    if (entry.level === 0 || !option) return undefined;
    return () => {
      const usable = optionFor(optionsOf(entry) ?? [], castWayOf(option));
      return usable ? cast(entry, usable) : false;
    };
  };
  const [activeSlot, setActiveSlot] = useState('');
  const [drafts, setDrafts] = useState<ReadonlyMap<string, PickDraft>>(new Map());
  const draftOf = (swap: RestSwap) => draftPicks(drafts.get(swap.slot.id), swap.picks);
  const name = useCallback((ref: string) => labels.entry('spell', ref), [labels]);
  const itemName = useCallback((ref: string) => labels.entry('item', ref), [labels]);

  // Spells, their sources and the casting values
  const carried = sheet.carried ?? sheet.equipment.items;
  const grants = useMemo(() => itemSpellGrants(carried, play?.state.equipped, content, play ? (play.state.attuned ?? []) : undefined), [carried, play, content]);
  const entries = useMemo(() => spellbookEntries(sheet, content, grants), [sheet, content, grants]);
  const stats = useMemo(() => castingStats(sheet, content, grants), [sheet, content, grants]);
  const distinct = distinctStats(stats);
  const statsOf = (entry: SpellbookEntry): CastingStats => statsFor(entry, stats, sheet);
  const modifierOf = (entry: CastingStats | null) => entry?.modifier ?? 0;
  const sourceName = (entry: CastingStats) => labels.entry(entry.kind === 'class' ? 'class' : entry.kind, entry.ref);

  // Prepared spells as rest choices on top of the approved build
  const base = useMemo(() => (build ? resolveBuild(build, content) : null), [build, content]);
  const current = useMemo(() => (build && play ? resolveBuild(withRestChoices(build, play.state.restChoices, content), content) : null), [build, play, content]);
  const swaps = useMemo(() => (current ? restSwapSlots(current, content, 'long').filter((swap) => swap.slot.kind === 'spell') : []), [current, content]);
  const basePicks = useMemo(() => new Map((base ? restSwapSlots(base, content, 'long') : []).map((swap) => [swap.slot.id, swap.picks])), [base, content]);
  const prepareSlots: PrepareSlot[] = swaps.map((swap) => {
    const casting = sheet.spellcastingClasses.find((entry) => swap.slot.id.startsWith(`${entry.prefix}.`));
    return { slot: swap.slot, title: casting ? labels.entry('class', casting.class) : labels.slotTitle(swap.slot), picks: draftOf(swap) ?? swap.picks, max: swap.slot.count };
  });
  const setPicks = (slotId: string, picks: string[]) => {
    const swap = swaps.find((entry) => entry.slot.id === slotId);
    if (!swap || !play) return;
    const own = basePicks.get(slotId) ?? [];
    // Fewer picks than before stay a draft; what counts keeps an earlier pick in every free place
    const count = Math.min(swap.slot.count, Math.max(own.length, swap.picks.length));
    const complete = picks.length >= count;
    const stored = filledPicks(picks, swap.picks, count);
    setDrafts((value) => {
      const next = new Map(value);
      if (complete) next.delete(slotId);
      else next.set(slotId, { picks, stored });
      return next;
    });
    play.onChange(setRestChoice(play.state, slotId, restOverride(own, stored)));
  };
  const prepare = (slotId: string, ref: string) => {
    const slot = prepareSlots.find((entry) => entry.slot.id === slotId);
    if (!slot || slot.picks.includes(ref) || slot.picks.length >= slot.max || !slot.slot.options?.includes(ref)) return;
    setPicks(slotId, [...slot.picks, ref]);
  };
  const unprepare = (slotId: string, ref: string) => {
    const slot = prepareSlots.find((entry) => entry.slot.id === slotId);
    if (slot) setPicks(slotId, slot.picks.filter((value) => value !== ref));
  };
  const slotOf = (entry: SpellbookEntry) =>
    entry.prepared && !entry.always ? prepareSlots.find((slot) => slot.picks.includes(entry.ref) && entry.sources.some((source) => source.origin === 'prepared' && slot.slot.id.startsWith(`${source.key}.`))) : undefined;

  // Drafts: removed spells leave the list, added ones join it
  const shownEntries = useMemo(() => {
    const removed = new Set<string>();
    const added: SpellbookEntry[] = [];
    for (const slot of prepareSlots) {
      const stored = swaps.find((swap) => swap.slot.id === slot.slot.id)?.picks ?? [];
      for (const ref of stored) if (!slot.picks.includes(ref)) removed.add(ref);
      const casting = sheet.spellcastingClasses.find((entry) => slot.slot.id.startsWith(`${entry.prefix}.`));
      for (const ref of slot.picks) {
        if (stored.includes(ref) || !casting) continue;
        added.push({ ref, level: content.get('spell', ref)?.data.level ?? 1, sources: [{ kind: 'class', ref: casting.class, key: casting.prefix, origin: 'prepared' }], always: false, prepared: true, bookOnly: false, ritual: content.get('spell', ref)?.data.ritual ?? false, statsKey: casting.prefix });
      }
    }
    const result = entries.flatMap((entry): SpellbookEntry[] => {
      const add = added.find((value) => value.ref === entry.ref);
      if (add) return [{ ...entry, sources: [...add.sources, ...entry.sources], prepared: true, bookOnly: false, ritual: add.ritual }];
      if (!removed.has(entry.ref) || entry.always) return [entry];
      const rest = entry.sources.filter((source) => source.origin !== 'prepared');
      if (rest.length === 0) return [];
      // A Wizard's spell put back stays in the spellbook
      return [{ ...entry, sources: rest, prepared: false, bookOnly: rest.every((source) => source.origin === 'book'), ritual: entry.ritual && rest.some((source) => RITUAL_ORIGINS.includes(source.origin)) }];
    });
    return [...result, ...added.filter((value) => !entries.some((entry) => entry.ref === value.ref))];
  }, [entries, prepareSlots, swaps, sheet, content]);

  // Favorites: the player's own marks in the play state
  const favorites = useMemo(() => new Set(play?.state.favoriteSpells ?? []), [play?.state.favoriteSpells]);
  const onFavorite = play ? (ref: string) => (favorite: boolean) => play.onChange(setFavoriteSpell(play.state, ref, favorite)) : undefined;

  const optionsOf = (entry: SpellbookEntry): CastOption[] | null => (play ? castOptions(entry, play.state, play.limits) : null);
  // Every way including used up ones: the cards grey those out, the caster chooses the level
  const choicesOf = (entry: SpellbookEntry): CastChoice[] | null => (play ? castChoices(entry, play.state, play.limits) : null);
  const counterName = (key: string): string | null => {
    const cast = play?.limits.freeCasts.find((entry) => entry.key === key);
    const use = play?.limits.uses.find((entry) => entry.key === key);
    return cast?.counter && use ? labels.text(use.name) : null;
  };
  const optionLabel = (option: SheetCast): string => {
    if (option.kind === 'ritual') return t.card.optionRitual;
    const left = 'left' in option ? formatMessage(t.card.optionLeft, { left: option.left }) : null;
    const label =
      option.kind === 'slot'
        ? formatMessage(t.card.optionSlot, { level: option.level })
        : option.kind === 'pact'
          ? formatMessage(t.card.optionPact, { level: option.level })
          : option.kind === 'free'
            ? (counterName(option.key) ?? t.card.optionFree)
            : option.kind === 'at-will'
              ? formatMessage(t.card.optionAtWill, { item: itemName(option.item) })
              : formatMessage(t.card.optionItem, { item: itemName(option.item), cost: option.cost });
    return left ? `${label} · ${left}` : label;
  };
  const freeOf = (ref: string) => {
    const cast = play?.limits.freeCasts.find((entry) => entry.spell === ref);
    if (!cast || !play) return null;
    const use = play.limits.uses.find((entry) => entry.key === cast.key);
    const max = use?.max ?? cast.max;
    return { cast, max, left: Math.max(0, max - (play.state.spentUses[cast.key] ?? 0)), recharge: use?.recharge ?? 'long' };
  };

  const cast = (entry: SpellbookEntry, option: SheetCast): boolean => {
    if (!play) return false;
    play.onChange(castWith(play.state, play.limits, option));
    const spell = name(entry.ref);
    const resource = option.kind === 'free' ? counterName(option.key) : null;
    showToast(
      option.kind === 'ritual'
        ? formatMessage(t.castRitualDone, { spell })
        : option.kind === 'at-will'
        ? formatMessage(t.castAtWillDone, { spell, item: itemName(option.item) })
        : option.kind === 'item'
          ? formatMessage(t.castItemDone, { spell, item: itemName(option.item), cost: option.cost })
          : option.kind === 'free'
            ? resource
              ? formatMessage(p.castCounterDone, { spell, resource })
              : formatMessage(p.castFreeDone, { spell })
            : formatMessage(option.kind === 'pact' ? p.castPactDone : p.castDone, { spell, level: option.level }),
    );
    const summon = summonSpellOf(entry.ref);
    if (summon && onSummon) onSummon(summon);
    return true;
  };

  // Cards: search of the sheet, filters, then by level and the chosen order
  const groups = useMemo(() => {
    const list = shownEntries.filter((entry) => {
      if (!visible(searchId.spell(entry.ref))) return false;
      return matchesSpell({ ref: entry.ref, always: entry.always, castable: entry.level === 0 || (choicesOf(entry) ?? []).some((choice) => choice.usable), favorite: favorites.has(entry.ref) }, filter, content, name(entry.ref));
    });
    const order = (a: SpellbookEntry, b: SpellbookEntry) => compareSpells(a.ref, b.ref, filter.sort, content, name, lang);
    // Favorites first as a group of their own (by level), then the others by level
    const byLevel = (items: SpellbookEntry[]) => {
      const map = new Map<number, SpellbookEntry[]>();
      for (const entry of items.filter((value) => !favorites.has(value.ref))) map.set(entry.level, [...(map.get(entry.level) ?? []), entry]);
      const favored = items.filter((value) => favorites.has(value.ref)).sort((a, b) => a.level - b.level || order(a, b));
      const levels = [...map.entries()].sort(([a], [b]) => a - b).map(([level, group]) => [level, group.sort(order)] as const);
      return [...(favored.length > 0 ? [['favorites', favored] as const] : []), ...levels];
    };
    return { ready: byLevel(list.filter((entry) => !entry.bookOnly)), learned: byLevel(list.filter((entry) => entry.bookOnly)) };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the texts are fixed for the page
  }, [shownEntries, filter, content, name, lang, visible, play?.state, play?.limits, favorites]);
  const levels = useMemo(() => [...new Set(shownEntries.map((entry) => entry.level))].sort((a, b) => a - b), [shownEntries]);

  const detailEntry = detailRef ? (shownEntries.find((entry) => entry.ref === detailRef) ?? null) : null;
  const detailSpell = detailRef ? content.get('spell', detailRef) : null;
  const detailChoices = detailEntry ? choicesOf(detailEntry) : null;
  const counts = prepareSlots.length > 0 ? prepareSlots.map((slot) => ({ key: slot.slot.id, title: slot.title, count: slot.picks.length, max: slot.max })) : preparedCounts(sheet).map((entry) => ({ key: entry.key, title: labels.entry('class', entry.ref), count: entry.count, max: entry.max }));
  const panelOpen = panel && prepareSlots.length > 0 && !restOnly;
  const free = prepareSlots.reduce((sum, slot) => sum + Math.max(0, slot.max - slot.picks.length), 0);
  const activeId = prepareSlots.some((slot) => slot.slot.id === activeSlot) ? activeSlot : (prepareSlots[0]?.slot.id ?? '');

  // The class a spell is prepared for: the panel's class when it offers the spell
  const slotFor = (ref: string) =>
    prepareSlots.find((slot) => slot.slot.id === activeId && slot.slot.options?.includes(ref)) ?? prepareSlots.find((slot) => slot.slot.options?.includes(ref));
  const prepareRef = (ref: string) => {
    const slot = slotFor(ref);
    if (slot) prepare(slot.slot.id, ref);
  };
  // Putting back a spell outside a Wizard's spellbook opens the bar to choose another one
  const putBack = (entry: SpellbookEntry, slotId: string) => {
    unprepare(slotId, entry.ref);
    if (!entry.sources.some((source) => source.origin === 'book')) setPanel(true);
  };
  const learnedCount = groups.learned.reduce((sum, [, items]) => sum + items.length, 0);
  const levelTitle = (level: number | 'favorites') => (level === 'favorites' ? t.favorites : level === 0 ? dictionary.characters.view.cantrips : formatMessage(dictionary.rules.spellLevel, { level }));

  return (
    <div className="realm-spellbook">
      <div className="min-w-0 space-y-5">
        {shows('spellcasting') && (
          <div className="realm-spellbook__bar">
            <div className="realm-spellbook__stats">
              {distinct.map((entry) => (
                <div key={entry.key} className="realm-spellbook__stat-group">
                  <div className="realm-spellbook__capsule">
                    <StatCapsule icon="shield-check" value={String(entry.saveDc)} label={t.saveDc} />
                  </div>
                  <div className="realm-spellbook__capsule">
                    <StatCapsule
                      icon="wand"
                      value={labels.modifier(entry.attackBonus)}
                      label={t.attack}
                      ariaLabel={roller ? formatMessage(p.roll, { label: distinct.length > 1 ? `${p.spellAttack} (${sourceName(entry)})` : p.spellAttack }) : undefined}
                      onClick={roller ? () => roller.d20('spell-attack', distinct.length > 1 ? `${p.spellAttack} (${sourceName(entry)})` : p.spellAttack, entry.attackBonus) : undefined}
                    />
                  </div>
                  {distinct.length > 1 && <span className="realm-spellbook__source">{sourceName(entry)}</span>}
                  <SearchAlias id={searchId.castingStats(entry.key)} />
                </div>
              ))}
              {counts.map((entry) => (
                <div key={entry.key} className="realm-spellbook__capsule">
                  <StatCapsule icon="book-open" value={formatMessage(t.preparedCount, entry)} label={counts.length > 1 ? `${t.prepared} (${entry.title})` : t.prepared} />
                </div>
              ))}
              <div className="realm-spellbook__actions">
                {prepareSlots.length > 0 && (
                  <Button
                    variant={panelOpen ? 'primary' : 'secondary'}
                    size="sm"
                    icon={restOnly && !restOnly.open ? 'lock' : 'book-open'}
                    aria-expanded={restOnly ? undefined : panelOpen}
                    aria-describedby={restOnly ? 'spells-only-after-rest' : undefined}
                    disabled={restOnly ? !restOnly.open : false}
                    onClick={restOnly ? (restOnly.open ?? undefined) : () => setPanel(!panel)}
                  >
                    {t.prepare}
                  </Button>
                )}
                {spellbookEdit && <CopySpell edit={spellbookEdit} content={content} labels={labels} dictionary={dictionary} />}
              </div>
            </div>
            {restOnly && prepareSlots.length > 0 && (
              <p id="spells-only-after-rest" className="text-xs text-fg-muted">
                {restOnly.open ? r.open : r.locked}
              </p>
            )}
            {/* While a rest has to come first the line above says so */}
            {free > 0 && !panelOpen && !(restOnly && !restOnly.open) && <p className="text-xs text-fg-muted">{free === 1 ? dictionary.openChoices.prepareOne : formatMessage(dictionary.openChoices.prepareMore, { count: free })}</p>}
            {play && shows('slots') && <SpellSlots play={play} dictionary={dictionary} />}
          </div>
        )}

        <SpellFilterBar filter={filter} onChange={setFilter} dictionary={dictionary} levels={levels} />

        <section className="space-y-5" aria-labelledby="spells-ready">
          <header className="space-y-0.5">
            <h3 id="spells-ready" className="flex items-center gap-2 font-serif text-lg font-bold text-heading">
              <Icon name="wand" />
              {t.readyTitle}
            </h3>
            <p className="text-xs text-fg-muted">{t.readyHint}</p>
            {counts.map((entry) => (
              <p key={entry.key} className="text-xs font-semibold text-accent">
                {formatMessage(t.readyCount, { class: entry.title, count: entry.count, max: entry.max })}
              </p>
            ))}
          </header>
          {groups.ready.length === 0 && <p className="text-sm text-fg-muted">{t.filters.none}</p>}
          {groups.ready.map(([level, items]) => (
            <section key={level} className="space-y-2" aria-labelledby={`spell-level-${level}`}>
              <h4 id={`spell-level-${level}`} className="flex items-center gap-1.5 font-serif font-bold text-heading">
                {level === 'favorites' && <Icon name="star" className="realm-fav-mark" />}
                {levelTitle(level)}
                <span className="ml-2 text-xs font-normal text-fg-muted">{items.length}</span>
              </h4>
              <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                {items.map((entry) => {
                  const slot = slotOf(entry);
                  const own = statsOf(entry);
                  return (
                    <SpellCard
                      key={entry.ref}
                      entry={entry}
                      content={content}
                      labels={labels}
                      dictionary={dictionary}
                      locale={lang}
                      characterLevel={sheet.level}
                      stats={own}
                      abilityModifier={modifierOf(own)}
                      choices={choicesOf(entry)}
                      free={freeOf(entry.ref)}
                      itemName={itemName}
                      optionLabel={optionLabel}
                      roller={roller}
                      onCast={play ? (option) => cast(entry, option) : undefined}
                      onDetails={() => setDetailRef(entry.ref)}
                      preparedFor={slot?.title}
                      favorite={favorites.has(entry.ref)}
                      onFavorite={onFavorite?.(entry.ref)}
                      onUnprepare={slot && !restOnly ? () => putBack(entry, slot.slot.id) : undefined}
                      extraActions={(() => {
                        const repairSpell = care && roller && !roller.asks ? repairSpellOf(entry) : null;
                        if (!repairSpell) return undefined;
                        const waiting = repairOffers?.sent.filter((offer) => offer.spell === entry.ref) ?? [];
                        // Leveled repair spells: the caster chooses the way like on the cast button; used up ways stay greyed out
                        const ways = entry.level === 0 ? [] : (choicesOf(entry) ?? []).flatMap(({ option, usable }) => (option.kind === 'ritual' ? [] : [{ option, usable }]));
                        const first = ways[0];
                        const repairLabel = (option: CastOption) => formatMessage(dictionary.itemConditions.mending.repairWith, { option: optionLabel(option) });
                        return (
                          <>
                            {entry.level === 0 ? (
                              <Button size="sm" variant="secondary" icon="wrench" onClick={() => setRepairing({ spell: repairSpell, entry, option: null })}>
                                {dictionary.itemConditions.mending.repair}
                              </Button>
                            ) : first && ways.length > 1 ? (
                              <SplitButton
                                variant="secondary"
                                icon="wrench"
                                mainDisabled={!first.usable}
                                onClick={() => setRepairing({ spell: repairSpell, entry, option: first.option })}
                                menuLabel={formatMessage(dictionary.itemConditions.mending.repairMenu, { spell: name(entry.ref) })}
                                items={ways.map(({ option, usable }, index) => ({
                                  id: `repair-${option.kind}-${option.level}-${index}`,
                                  label: optionLabel(option),
                                  icon: 'wrench',
                                  disabled: !usable,
                                  onSelect: () => setRepairing({ spell: repairSpell, entry, option }),
                                }))}
                              >
                                {repairLabel(first.option)}
                              </SplitButton>
                            ) : first ? (
                              <Button size="sm" variant="secondary" icon="wrench" disabled={!first.usable} onClick={() => setRepairing({ spell: repairSpell, entry, option: first.option })}>
                                {repairLabel(first.option)}
                              </Button>
                            ) : null}
                            {waiting.map((offer) => (
                              <span key={offer.id} className="inline-flex items-center gap-2 text-2xs text-fg-muted">
                                <Icon name="hourglass" />
                                {formatMessage(dictionary.itemConditions.mending.waiting, { character: offer.target })}
                                <button type="button" className="realm-details-link" onClick={() => repairOffers?.withdraw(offer.id)}>
                                  {dictionary.itemConditions.mending.withdraw}
                                </button>
                              </span>
                            ))}
                          </>
                        );
                      })()}
                    />
                  );
                })}
              </ul>
            </section>
          ))}
        </section>

        {learnedCount > 0 && (
          <section className="realm-spellbook__learned" aria-labelledby="spells-learned">
            <header className="space-y-0.5">
              <h3 id="spells-learned" className="flex items-center gap-2 font-serif text-lg font-bold text-fg-secondary">
                <Icon name="book-open" />
                {t.learnedTitle}
                <span className="text-xs font-normal text-fg-muted">{learnedCount}</span>
              </h3>
              <p className="text-xs text-fg-muted">{restOnly ? r.learned : t.learnedHint}</p>
            </header>
            {groups.learned.map(([level, items]) => (
              <section key={level} className="space-y-2" aria-label={levelTitle(level)}>
                <h4 className="flex items-center gap-1.5 font-serif font-bold text-fg-secondary">
                  {level === 'favorites' && <Icon name="star" className="realm-fav-mark" />}
                  {levelTitle(level)}
                  <span className="ml-2 text-xs font-normal text-fg-muted">{items.length}</span>
                </h4>
                <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
                  {items.map((entry) => {
                    const slot = slotFor(entry.ref);
                    const own = statsOf(entry);
                    return (
                      <SpellCard
                        key={entry.ref}
                        entry={entry}
                        content={content}
                        labels={labels}
                        dictionary={dictionary}
                        locale={lang}
                        characterLevel={sheet.level}
                        stats={own}
                        abilityModifier={modifierOf(own)}
                        choices={choicesOf(entry)}
                        free={null}
                        itemName={itemName}
                        optionLabel={optionLabel}
                        onCast={play ? (option) => cast(entry, option) : undefined}
                        onDetails={() => setDetailRef(entry.ref)}
                        onPrepare={slot && !restOnly ? () => prepareRef(entry.ref) : undefined}
                        favorite={favorites.has(entry.ref)}
                        onFavorite={onFavorite?.(entry.ref)}
                        prepareBlocked={slot && !restOnly && slot.picks.length >= slot.max ? formatMessage(t.full, { max: slot.max }) : undefined}
                      />
                    );
                  })}
                </ul>
              </section>
            ))}
          </section>
        )}
      </div>


      {panelOpen && (
        <SpellPreparePanel
          slots={prepareSlots}
          active={activeId}
          onActive={setActiveSlot}
          onPrepare={prepare}
          onDetails={setDetailRef}
          favorites={favorites}
          onClose={() => setPanel(false)}
          content={content}
          labels={labels}
          dictionary={dictionary}
          locale={lang}
          draft={swaps.some((swap) => swap.slot.id === activeId && draftOf(swap) !== null)}
        />
      )}

      <DetailDrawer
        open={detailSpell != null}
        title={detailSpell ? labels.text(detailSpell.name) : ''}
        subtitle={detailSpell ? spellSubtitle(detailSpell, dictionary) : undefined}
        picture={detailSpell && <SpellPicture spell={detailSpell} />}
        onClose={close}
        closeLabel={dictionary.ui.close}
        footer={
          detailEntry && detailChoices && detailEntry.level > 0 ? (
            detailChoices.length > 0 ? (
              <div className="space-y-2">
                <p className="text-2xs font-semibold text-fg-muted">{detailEntry.ritual ? t.card.cast : p.castHeading}</p>
                <div className="flex flex-wrap gap-2">
                  {detailChoices.map(({ option, usable }, index) => (
                    <Button
                      key={`${option.kind}-${option.level}-${index}`}
                      variant="secondary"
                      size="sm"
                      icon="wand"
                      disabled={!usable}
                      onClick={() => {
                        cast(detailEntry, option);
                        close();
                      }}
                    >
                      {optionLabel(option)}
                    </Button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="text-xs text-fg-muted">{formatMessage(p.castNoSlot, { spell: name(detailEntry.ref) })}</p>
            )
          ) : undefined
        }
      >
        {detailSpell && <SpellDetailBody spell={detailSpell} entry={detailEntry ?? null} sheet={sheet} stats={stats} content={content} labels={labels} dictionary={dictionary} locale={lang} />}
      </DetailDrawer>
      {care && repairing && (
        <RepairSpellDialog open onClose={() => setRepairing(null)} care={care} spell={repairing.spell} way={repairing.option ? castWayOf(repairing.option) : undefined} spend={spendFor(repairing.entry, repairing.option)} labels={labels} dictionary={dictionary} />
      )}
    </div>
  );
}
