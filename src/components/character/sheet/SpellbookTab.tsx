/**
 * "Spells" tab (only for spellcasters; redesign, stage 6): spell attack, save
 * DC and prepared spells, then the spells as rows by level, each level with
 * its slots as dots: favorites first, then cantrips to level 9, and apart
 * below what is learned but not prepared (a Wizard's spellbook). A row opens
 * the spell with everything to cast it (SpellCasting.tsx): beside the list
 * where there is room, otherwise in the detail drawer. "Prepare" opens a
 * window with every spell the character may prepare (rest choices of the play
 * state). Spells the player marks as favorites also stand in the first tab.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Button from '../../base/Button';
import SplitButton from '../../base/SplitButton';
import Icon from '../../base/Icon';
import DetailDrawer from '../../base/DetailDrawer';
import { later } from '../../base/Later';
import { useElementWide } from '../../../lib/ui/useElementWide';
import type { SwapAsk, SwapBring } from '../swap/SwapDialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/restChoices';
import '../../../i18n/parts/items';
import '../../../i18n/parts/openChoices';
import '../../../i18n/parts/spellbook';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterBuild, CharacterSheet } from '../../../lib/rules/srd521/types';
import { resetRestChoices, setFavoriteSpell, setSpentPact, setSpentSlots, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { formatMessage } from '../../../lib/ui/format';
import { Uses, type PlayLabels } from '../../play/playParts';
import { showToast } from '../../../lib/ui/toast';
import { summonSpellOf, type SummonSpell } from '../../../lib/play/summons';
import type { Roller } from '../../play/useRoller';
import { spellSubtitle } from '../SpellPicture';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import CopySpell, { type SpellbookEdit } from './CopySpell';
import { searchId, useSearchFilter, useSearchModule } from './searchContext';
import { resolveBuild } from '../../../lib/rules/srd521/choices';
import { picksAtRest, restBaseOf, restOverride, restSwapSlots, withRestChoices } from '../../../lib/rules/srd521/restChoices';
import { castChoices, castOptions, castWayOf, castWith, castingStats, distinctStats, itemSpellGrants, optionFor, preparedCounts, spellbookEntries, statsFor, type CastChoice, type SheetCast, type CastOption, type CastingStats, type SpellbookEntry } from '../../../lib/play/spellbook';
import { useSrdPictures } from '../../../lib/srd/useSrdPicture';
import { SpellRow } from './SpellCards';
import SpellCasting from './SpellCasting';
import SpellDetailBody from './SpellDetailBody';
import SpellFilterBar from './SpellFilterBar';
import RepairSpellDialog from './RepairSpellDialog';
import { useRepairOffersContext } from '../useRepairOffers';
import { repairPowerOf, type RepairSpell } from '../../../lib/items/care';
import { useItemCareContext } from '../useItemCare';
import { compareSpells, emptySpellFilter, filterActive, matchesSpell, type SpellFilter } from './spellFilters';
import '../../../styles/play.css';
import '../../../styles/sheet.css';
import styles from '../../../styles/spellbook.late.css?url';

export { styles };

const SwapDialog = later(() => import('../swap/SwapDialog'), { spinner: true });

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

/** Slots of one spell level or of Pact Magic, spent and given back with a press on a dot */
interface SlotRow {
  level: number;
  name: string;
  searchId: string;
  count: number;
  spent: number;
  onSpent: (spent: number) => void;
}

function slotRows({ state, limits, onChange }: NonNullable<SpellbookTabProps['play']>, t: PlayLabels): SlotRow[] {
  const rows = limits.slots.flatMap((count, index): SlotRow[] => {
    const level = index + 1;
    return count > 0 ? [{ level, name: formatMessage(t.slotLevel, { level }), searchId: searchId.slot(level), count, spent: state.spentSlots[index] ?? 0, onSpent: (spent) => onChange(setSpentSlots(state, limits, level, spent)) }] : [];
  });
  const { pact } = limits;
  if (pact && pact.count > 0) rows.push({ level: pact.level, name: formatMessage(t.pactSlots, { level: pact.level }), searchId: searchId.pact, count: pact.count, spent: state.spentPact, onSpent: (spent) => onChange(setSpentPact(state, limits, spent)) });
  return rows;
}

/** From this width of the tab on an opened spell stands beside the list (rem) */
const BESIDE_REM = 42;

export default function SpellbookTab({ sheet, build = null, content, labels, dictionary, lang, roller, play, onSummon, spellbookEdit, restOnly = null }: SpellbookTabProps) {
  const t = dictionary.spellbook;
  const r = dictionary.restChoices.onlyAfterRest;
  const p = dictionary.characters.play;
  const shows = useSearchModule();
  const visible = useSearchFilter();
  // With the tab, not with the details: opening a spell asks for nothing ([SEC-1])
  useSrdPictures('spell');
  const [opened, setDetailRef] = useState<string | null>(null);
  const close = useCallback(() => setDetailRef(null), []);
  const { ref: root, wide } = useElementWide(BESIDE_REM);
  const [filter, setFilter] = useState<SpellFilter>(emptySpellFilter());
  /** "Prepare spells" is open: what counted then, and what it asks first */
  const [panel, setPanel] = useState<{ start: ReadonlyMap<string, string[]>; ask: SwapAsk | null; bring: SwapBring | null } | null>(null);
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
  const name = useCallback((ref: string) => labels.entry('spell', ref), [labels]);
  const itemName = useCallback((ref: string) => labels.entry('item', ref), [labels]);

  // Spells, their sources and the casting values
  const carried = sheet.carried ?? sheet.equipment.items;
  const grants = useMemo(() => itemSpellGrants(carried, play?.state.equipped, content, play ? (play.state.attuned ?? []) : undefined), [carried, play, content]);
  const entries = useMemo(() => spellbookEntries(sheet, content, grants), [sheet, content, grants]);
  const stats = useMemo(() => castingStats(sheet, content, grants), [sheet, content, grants]);
  const distinct = distinctStats(stats);
  const statsOf = (entry: SpellbookEntry): CastingStats => statsFor(entry, stats, sheet);
  const sourceName = (entry: CastingStats) => labels.entry(entry.kind === 'class' ? 'class' : entry.kind, entry.ref);

  // Prepared spells as rest choices on top of the approved build
  const base = useMemo(() => (build ? resolveBuild(build, content) : null), [build, content]);
  const current = useMemo(() => (build && play ? resolveBuild(withRestChoices(build, play.state.restChoices, content, play.state.restBase, play.limits.sheet), content) : null), [build, play, content]);
  const swaps = useMemo(() => (current ? restSwapSlots(current, content, 'long').filter((swap) => swap.slot.kind === 'spell') : []), [current, content]);
  const onSheet = useMemo(() => new Map((base ? restSwapSlots(base, content, 'long') : []).map((swap) => [swap.slot.id, swap])), [base, content]);
  const prepareSlots = swaps.map((swap) => {
    const casting = sheet.spellcastingClasses.find((entry) => swap.slot.id.startsWith(`${entry.prefix}.`));
    return { ...swap, title: casting ? labels.entry('class', casting.class) : labels.slotTitle(swap.slot), max: swap.slot.count };
  });
  const setPicks = (picks: Iterable<readonly [string, readonly string[]]>) => {
    if (!play) return;
    const next = [...picks].map(([id, values]) => {
      const { picks: own, stored } = onSheet.get(id) ?? { picks: [], stored: [] };
      return [id, restOverride(own, values), restBaseOf(stored, play.limits.sheet)] as const;
    });
    play.onChange(resetRestChoices(play.state, next));
  };
  const slotOf = (entry: SpellbookEntry) =>
    entry.prepared && !entry.always ? prepareSlots.find((slot) => slot.picks.includes(entry.ref) && entry.sources.some((source) => source.origin === 'prepared' && slot.slot.id.startsWith(`${source.key}.`))) : undefined;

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
  const optionText = (option: SheetCast): { label: string; left: string | null } => {
    if (option.kind === 'ritual') return { label: t.card.optionRitual, left: null };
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
    return { label, left };
  };
  const optionLabel = (option: SheetCast): string => {
    const { label, left } = optionText(option);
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
    const list = entries.filter((entry) => {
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
  }, [entries, filter, content, name, lang, visible, play?.state, play?.limits, favorites]);
  const levels = useMemo(() => [...new Set(entries.map((entry) => entry.level))].sort((a, b) => a - b), [entries]);

  const slots = play ? slotRows(play, p).filter((row) => visible(row.searchId)) : [];
  // A level whose spells all stand among the favorites keeps its slots in view
  const filtered = filterActive(filter);
  const ready = [...groups.ready];
  for (const { level } of slots) if (!filtered && !ready.some(([group]) => group === level)) ready.push([level, []]);
  const rankOf = (level: number | 'favorites') => (level === 'favorites' ? -1 : level);
  ready.sort(([one], [other]) => rankOf(one) - rankOf(other));

  // Beside the list a spell is always open: the first one until another is chosen. It stays open when it moves
  // within the list (another level, a favorite), or a damage roll that waits in it would be lost
  const first = [...ready, ...groups.learned].flatMap(([, items]) => items)[0]?.ref ?? null;
  const [standing, setStanding] = useState<string | null>(null);
  const byItself = standing && entries.some((entry) => entry.ref === standing) ? standing : first;
  if (wide && !opened && byItself !== standing) setStanding(byItself);
  const detailRef = opened ?? (wide ? byItself : null);
  const detailEntry = detailRef ? (entries.find((entry) => entry.ref === detailRef) ?? null) : null;
  const detailSpell = detailRef ? content.get('spell', detailRef) : null;
  const counts = prepareSlots.length > 0 ? prepareSlots.map((slot) => ({ key: slot.slot.id, title: slot.title, count: slot.picks.length, max: slot.max })) : preparedCounts(sheet).map((entry) => ({ key: entry.key, title: labels.entry('class', entry.ref), count: entry.count, max: entry.max }));
  const free = prepareSlots.reduce((sum, slot) => sum + Math.max(0, slot.max - slot.picks.length), 0);

  const openPanel = ({ ask = null, bring = null }: { ask?: SwapAsk | null; bring?: SwapBring | null } = {}) => setPanel({ start: picksAtRest(swaps), ask, bring });
  // The button that opened the window may be gone with the spell it stood at: the focus goes to what is open, or to "Prepare"
  const prepareButton = useRef<HTMLDivElement>(null);
  const hadPanel = useRef(false);
  useEffect(() => {
    const closed = hadPanel.current && !panel;
    hadPanel.current = panel !== null;
    if (!closed) return;
    const gone = opened !== null && !entries.some((entry) => entry.ref === opened);
    if (gone) close();
    if (document.activeElement && document.activeElement !== document.body) return;
    const open = gone ? null : document.querySelector<HTMLElement>('.realm-drawer__panel');
    (open ?? prepareButton.current?.querySelector<HTMLElement>('[aria-haspopup="dialog"]'))?.focus();
  }, [panel, opened, entries, close]);
  const slotFor = (ref: string) => prepareSlots.find((slot) => slot.slot.options?.includes(ref));
  /** Takes a free place at once; without one the window asks which spell goes for it */
  const prepareRef = (ref: string) => {
    const slot = slotFor(ref);
    if (!slot) return;
    if (slot.picks.length < slot.max) setPicks([[slot.slot.id, [...slot.picks, ref]]]);
    else openPanel({ bring: { slot: slot.slot.id, value: ref } });
  };
  const learnedCount = groups.learned.reduce((sum, [, items]) => sum + items.length, 0);
  const always = useMemo(() => entries.filter((entry) => entry.always).map((entry) => entry.ref), [entries]);
  const levelTitle = (level: number | 'favorites') => (level === 'favorites' ? t.favorites : level === 0 ? dictionary.characters.view.cantrips : formatMessage(dictionary.rules.spellLevel, { level }));

  /** Repairs with an opened spell (Mending): the way to cast it is chosen first, used up ways stay greyed out */
  const repairOf = (entry: SpellbookEntry) => {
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
          <Button size="sm" icon="wrench" onClick={() => setRepairing({ spell: repairSpell, entry, option: null })}>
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
          <Button size="sm" icon="wrench" disabled={!first.usable} onClick={() => setRepairing({ spell: repairSpell, entry, option: first.option })}>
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
  };

  /** "Level 1, 2 slots left", for the favorites */
  const slotsOf = (entry: SpellbookEntry): string | undefined => {
    const slot = choicesOf(entry)?.find(({ option }) => option.kind === 'slot' || option.kind === 'pact')?.option;
    if (entry.level === 0 || !slot || !('left' in slot)) return entry.level === 0 ? undefined : levelTitle(entry.level);
    const left = dictionary.characters.sheet.atHandSlots;
    return formatMessage(slot.left === 0 ? left.none : slot.left === 1 ? left.one : left.many, { level: slot.level, count: slot.left });
  };
  const rowOf = (entry: SpellbookEntry, among: number | 'favorites') => (
    <SpellRow
      key={entry.ref}
      entry={entry}
      content={content}
      labels={labels}
      dictionary={dictionary}
      locale={lang}
      characterLevel={sheet.level}
      stats={statsOf(entry)}
      choices={choicesOf(entry)}
      free={entry.bookOnly ? null : freeOf(entry.ref)}
      itemName={itemName}
      favorite={favorites.has(entry.ref)}
      slotsLeft={among === 'favorites' ? slotsOf(entry) : undefined}
      current={wide && entry.ref === detailRef}
      onDetails={() => setDetailRef(entry.ref)}
    />
  );

  /** What stands in the opened spell between its values and its text */
  const castingOf = (entry: SpellbookEntry) => {
    const prepared = entry.bookOnly ? undefined : slotOf(entry);
    const slot = entry.bookOnly ? slotFor(entry.ref) : undefined;
    return (
      <SpellCasting
        key={entry.ref}
        entry={entry}
        content={content}
        labels={labels}
        dictionary={dictionary}
        locale={lang}
        characterLevel={sheet.level}
        stats={statsOf(entry)}
        choices={choicesOf(entry)}
        optionText={optionText}
        roller={entry.bookOnly ? undefined : roller}
        onCast={play ? (option) => cast(entry, option) : undefined}
        // Beside the list the spell stays open
        onDone={() => {
          if (!wide) close();
        }}
        favorite={favorites.has(entry.ref)}
        onFavorite={onFavorite?.(entry.ref)}
        onSwap={prepared && !restOnly ? () => openPanel({ ask: { slot: prepared.slot.id, value: entry.ref } }) : undefined}
        onPrepare={slot && !restOnly ? () => prepareRef(entry.ref) : undefined}
        repair={entry.bookOnly ? undefined : repairOf(entry)}
      />
    );
  };
  const details = detailSpell && <SpellDetailBody spell={detailSpell} entry={detailEntry} sheet={sheet} stats={stats} content={content} labels={labels} dictionary={dictionary} locale={lang} picture casting={detailEntry && castingOf(detailEntry)} />;
  const value = (key: string, label: string, text: string) => (
    <span key={key}>
      {label} <span className="realm-num text-lg font-semibold">{text}</span>
    </span>
  );

  return (
    <div ref={root} className="realm-spellbook" data-beside={wide || undefined}>
      <div className="min-w-0 space-y-5">
        {shows('spellcasting') && (
          <header>
            <div className="flex flex-wrap items-center justify-between gap-x-4">
              <h3 className="realm-sheet-title">{dictionary.characters.sheet.tabs.spells}</h3>
              <div ref={prepareButton} className="flex flex-wrap items-center">
                {spellbookEdit && <CopySpell edit={spellbookEdit} content={content} labels={labels} dictionary={dictionary} />}
                {prepareSlots.length > 0 && (
                  <Button size="sm" icon={restOnly && !restOnly.open ? 'lock' : 'book-open'} aria-haspopup={restOnly ? undefined : 'dialog'} aria-describedby={restOnly ? 'spells-only-after-rest' : undefined} disabled={restOnly ? !restOnly.open : false} onClick={restOnly ? (restOnly.open ?? undefined) : () => openPanel()}>
                    {t.prepareOne}
                  </Button>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs">
              {distinct.map((entry) => {
                const label = distinct.length > 1 ? `${p.spellAttack} (${sourceName(entry)})` : p.spellAttack;
                const attack = labels.modifier(entry.attackBonus);
                return (
                  <span key={entry.key} className="flex flex-wrap items-baseline gap-x-5">
                    {distinct.length > 1 && <span className="font-semibold">{sourceName(entry)}</span>}
                    {roller ? (
                      <button type="button" className="realm-rollable min-h-9" aria-label={formatMessage(p.roll, { label })} onClick={() => roller.d20('spell-attack', label, entry.attackBonus)}>
                        {value('attack', p.attack, attack)}
                      </button>
                    ) : (
                      value('attack', p.attack, attack)
                    )}
                    {value('dc', t.filters.flags.save, String(entry.saveDc))}
                    <SearchAlias id={searchId.castingStats(entry.key)} />
                  </span>
                );
              })}
              {counts.map((entry) => value(entry.key, counts.length > 1 ? `${t.prepared} (${entry.title})` : t.prepared, formatMessage(p.hpOf, { value: entry.count, max: entry.max })))}
            </div>
            {restOnly && prepareSlots.length > 0 && (
              <p id="spells-only-after-rest" className="text-xs text-fg-muted">
                {restOnly.open ? r.open : r.locked}
              </p>
            )}
            {/* While a rest has to come first the line above says so */}
            {free > 0 && !(restOnly && !restOnly.open) && <p className="text-xs text-warning">{free === 1 ? dictionary.openChoices.prepareOne : formatMessage(dictionary.openChoices.prepareMore, { count: free })}</p>}
          </header>
        )}

        <SpellFilterBar filter={filter} onChange={setFilter} dictionary={dictionary} levels={levels} />

        {ready.length === 0 && learnedCount === 0 && <p className="text-sm text-fg-muted">{t.filters.none}</p>}
        {ready.map(([level, items]) => (
          <section key={level} aria-labelledby={`spell-level-${level}`}>
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4">
              <h3 id={`spell-level-${level}`} className="font-serif text-xl font-medium text-heading">
                {levelTitle(level)}
              </h3>
              {slots
                .filter((row) => row.level === level)
                .map((row) => (
                  <span key={row.searchId} className="flex flex-wrap items-center gap-x-2 text-xs">
                    {row.searchId === searchId.pact && <span>{row.name}</span>}
                    <Uses name={row.name} count={row.count} spent={row.spent} onSpent={row.onSpent} t={p} />
                    <span className="text-fg-secondary">{row.spent >= row.count ? t.slotsNone : formatMessage(t.slotsLeft, { left: row.count - row.spent, max: row.count })}</span>
                    <SearchAlias id={row.searchId} />
                  </span>
                ))}
            </div>
            {items.length > 0 && <ul className="realm-surface realm-list-rule px-3 py-1">{items.map((entry) => rowOf(entry, level))}</ul>}
          </section>
        ))}

        {learnedCount > 0 && (
          <section className="space-y-3" aria-labelledby="spells-learned">
            <header>
              <h3 id="spells-learned" className="font-serif text-xl font-medium text-heading">
                {t.learnedTitle}
              </h3>
              <p className="text-xs text-fg-muted">{restOnly ? r.learned : t.learnedHint}</p>
            </header>
            {groups.learned.map(([level, items]) => (
              <section key={level} aria-label={levelTitle(level)}>
                <h4 className="mb-1 text-xs font-semibold text-fg-secondary">{levelTitle(level)}</h4>
                <ul className="realm-surface realm-list-rule px-3 py-1">{items.map((entry) => rowOf(entry, level))}</ul>
              </section>
            ))}
          </section>
        )}
      </div>

      {wide && detailSpell && (
        <section className="realm-spellbook__open" aria-label={labels.text(detailSpell.name)}>
          <h3 className="realm-sheet-title break-words hyphens-auto">{labels.text(detailSpell.name)}</h3>
          {details}
        </section>
      )}

      {panel && current && prepareSlots.length > 0 && !restOnly && (
        <SwapDialog
          title={t.panelTitle}
          sections={prepareSlots.map(({ slot, title, picks, limit }) => {
            const start = panel.start.get(slot.id) ?? [];
            const own = onSheet.get(slot.id)?.picks ?? [];
            return { slot, title, picks, start, limit: null, unsaid: limit !== null, always, onSheet: restOverride(own, picks) && restOverride(own, start) ? own : undefined };
          })}
          ask={panel.ask}
          bring={panel.bring}
          buttons={{ goOn: t.panelDone, done: t.panelDone }}
          hint={t.panelHint}
          onDone={() => setPanel(null)}
          onHide={() => setPanel(null)}
          onPicks={setPicks}
          context={{ resolved: current, content, labels, dictionary }}
        />
      )}
      {!wide && (
        <DetailDrawer open={detailSpell != null} title={detailSpell ? labels.text(detailSpell.name) : ''} subtitle={detailSpell ? spellSubtitle(detailSpell, dictionary) : undefined} onClose={close} closeLabel={dictionary.ui.close}>
          {details}
        </DetailDrawer>
      )}
      {care && repairing && (
        <RepairSpellDialog open onClose={() => setRepairing(null)} care={care} spell={repairing.spell} way={repairing.option ? castWayOf(repairing.option) : undefined} spend={spendFor(repairing.entry, repairing.option)} labels={labels} dictionary={dictionary} />
      )}
    </div>
  );
}
