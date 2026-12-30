/**
 * Character sheet of the character page, split into tabs: rolls, actions,
 * spellbook (spellcasters and characters with feat or species spells),
 * inventory, features with the person, and companions (when the character has
 * some, the player may add one, or a spell of the character summons one).
 * `sheetTabs` (src/lib/characters/sheetTabs.ts) says which part stands in
 * which tab. The active tab lives in the URL hash (`#actions`), so reloading
 * and going back keep it. Core values and hit points sit above the tabs
 * (PlayPanel with CoreStats).
 *
 * The search beside the tabs replaces the browser's Ctrl+F on this page
 * (a second Ctrl+F in the field opens the browser search). It looks in all
 * languages of the app (searchIndex.ts), hides entries and modules without
 * a hit, counts hits per tab and switches to the first tab with hits.
 * The bar with the tabs stays at the top while the content scrolls, with name
 * and vital values where the head has scrolled away; on phones swiping
 * sideways moves between the tabs (TabSwipe).
 */
import { flushSync } from 'react-dom';
import { later, reportFailure } from '../../base/Later';
import { SheetSrdNotice } from '../../content/SrdNotice';
import { itemSpellGrants } from '../../../lib/play/spellbook';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type KeyboardEvent, type ReactNode } from 'react';
import Icon from '../../base/Icon';
import SearchField from '../../base/SearchField';
import { scrollBehavior } from '../../../lib/ui/motion';
import { scrollerOf } from '../../../lib/ui/scroller';
import type TabSwipePart from '../../base/TabSwipe';
import '../../../styles/sheet.css';
import '../../../styles/sheet-phone.css';
import Tabs, { panelId, tabPanelProps, type TabItem } from '../../base/Tabs';
import { useAllTranslations } from '../../../i18n/useAllTranslations';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/sheetSearch';
import type { SpellbookTabProps } from './SpellbookTab';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterStorySection } from '../../../lib/rules/srd521/parse';
import type { CharacterReferences } from '../../../lib/rules/srd521/references';
import type { CharacterBuild, CharacterSheet } from '../../../lib/rules/srd521/types';
import { heal, playLimits, setEquipped, setExhaustion, setLiquids, setPacks, setStowedFuel, setAttuned, setDoses, setCondition, setSustenance, setPlayNotes, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import type { Change } from '../../play/usePlayState';
import { undoable } from './takeBack';
import { hitsPerTab, SHEET_PARTS, sheetTabs, tabFromHash, tabOfPart, type SheetPart, type SheetTab } from '../../../lib/characters/sheetTabs';
import { EMPTY_RESULT, searchSheet } from '../../../lib/sheetSearch/search';
import { latePart } from '../../../lib/ui/latePart';
import { formatMessage } from '../../../lib/ui/format';
import type { Roller } from '../../play/useRoller';
import { createRulesLabels, type RulesLabels } from '../labels';
import AbilitiesTab from './AbilitiesTab';
import type { InventoryLedgerView } from '../useInventoryLedger';
import { SheetSearchContext } from './searchContext';
import { BriefValues, type SheetBrief } from '../SheetLayout';
import { useStuck } from './useStuck';
import type { CompanionEdit } from './CompanionsTab';
import { companionSearchNames, useMonsterIndex } from './useCreatureNames';
import type { Companion } from '../../../lib/rules/srd521/companions';
import { summonSpellOf, type SummonSpell } from '../../../lib/play/summons';
import { hasSpells, sheetSpellRefs } from '../../../lib/rules/srd521/featureSpells';
import type { SheetPersona } from './PersonaStory';
import type { CreatureEntryTerms } from './searchIndex';
import { COMPANION_PLAY_LIMITS } from '../../../lib/play/companions';
import type { SpellbookEdit } from './CopySpell';

// Loaded when they are shown (fix plan S8)
const ActionsTab = later(() => import('./ActionsTab'), { start: 'seen', spinner: true, ahead: true, className: 'mt-5' });
const SpellbookTab = later(() => import('./SpellbookTab'), { start: 'seen', spinner: true, ahead: true, className: 'mt-5' });
const InventoryTab = later(() => import('./InventoryTab'), { start: 'seen', spinner: true, ahead: true, className: 'mt-5' });
const FeaturesTab = later(() => import('./FeaturesTab'), { start: 'seen', spinner: true, ahead: true, className: 'mt-5' });
const PersonaFacts = later(() => import('./PersonaFacts'), { start: 'seen', ahead: true });
const PersonaStory = later(() => import('./PersonaStory'), { start: 'seen', spinner: true, ahead: true, className: 'mt-5' });
const CompanionsTab = later(() => import('./CompanionsTab'), { start: 'seen', spinner: true, ahead: true, className: 'mt-5' });
/** Only who searches needs the index; the field fetches it when it is entered */
const searchIndex = latePart(() => import('./searchIndex').then(({ buildSheetIndex }) => ({ default: buildSheetIndex })));
/** Only an addition for fingers: the tabs work before it is there */
const TabSwipe = later<ComponentProps<typeof TabSwipePart<SheetTab>>>(() => import('../../base/TabSwipe'), { start: 'idle' });

const TAB_ICONS = {
  abilities: 'dices',
  actions: 'swords',
  spells: 'book-open',
  inventory: 'backpack',
  features: 'scroll-text',
  persona: 'user',
  companions: 'paw-print',
} as const satisfies Record<SheetPart, TabItem<SheetTab>['icon']>;

const ID_PREFIX = 'sheet';
/** Tabs with d20 rolls, where the advantage switch shows */
const ROLL_TABS: ReadonlySet<SheetTab> = new Set(['abilities', 'actions', 'spells']);

interface CharacterSheetTabsProps {
  sheet: CharacterSheet;
  build: CharacterBuild | null;
  story: CharacterStorySection | null;
  notes: string;
  /** Choices from a previous campaign, for names in every search language */
  references?: CharacterReferences;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  userId: string;
  roller?: Roller;
  play?: { state: CharacterPlayState; limits: PlayLimits; onChange: (next: Change, repeated?: boolean, back?: boolean) => void };
  /** The portrait in the middle of the paper doll (inventory tab) */
  portrait?: ReactNode;
  /** Between the tabs and their content, whichever is open (notices of the page) */
  notices?: ReactNode;
  /** Name and vital values, above the tabs while the head is scrolled away */
  brief?: { name: string; values?: SheetBrief };
  /** Shown above the content of tabs with rolls (advantage switch) */
  toolbar?: (tab: SheetTab) => ReactNode;
  companions?: readonly Companion[];
  /** The owner may add, rename and remove companions */
  companionEdit?: CompanionEdit;
  /** The owner may copy spells into a spellbook */
  spellbookEdit?: SpellbookEdit;
  /** Prepared spells change only after a rest (campaign rule); `open` leads to the choices while one waits for an answer */
  restOnly?: SpellbookTabProps['restOnly'];
  /** Gold and items from the campaign's inventory ledger */
  inventory?: InventoryLedgerView | null;
  /** Parts left out (other members' view of a character: no persona, no inventory) */
  hiddenParts?: readonly SheetPart[];
  /** Another action in the Companions tab; shows the tab without companions too (DM roles: assign a companion) */
  companionAction?: ReactNode;
  /** NPC pages: story and notes of the persona tab */
  persona?: SheetPersona;
  /** NPCs with a stat block: its entries in place of the actions of a class */
  creature?: { actions: ReactNode; entries: readonly CreatureEntryTerms[]; /** Above the inventory */ gear?: ReactNode };
  /** The part whose tab is shown first, when it isn't the first there is */
  start?: SheetPart;
}

/** Phones and tablets: no keyboard to name a shortcut for */
const TOUCH = '(max-width: 39.9375rem), (pointer: coarse)';
const watchTouch = (changed: () => void) => {
  const media = window.matchMedia(TOUCH);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
};

export default function CharacterSheetTabs(props: CharacterSheetTabsProps) {
  const { sheet, build, story, notes, references, content, labels, dictionary, lang, userId, roller, play, toolbar, notices, brief, companions = [], companionEdit, spellbookEdit, restOnly, inventory = null, portrait, hiddenParts, companionAction, persona, creature } = props;
  const t = dictionary.characters.sheet;
  const s = dictionary.sheetSearch;
  const touch = useSyncExternalStore(watchTouch, () => window.matchMedia(TOUCH).matches, () => false);
  // Spells of the character that summon a creature (only playable characters summon)
  const playable = play !== undefined;
  const summonSpells = useMemo(() => {
    if (!playable) return [];
    const refs = sheetSpellRefs(sheet);
    const found = new Map<SummonSpell, string>();
    for (const ref of refs) {
      const spell = summonSpellOf(ref);
      if (spell && !found.has(spell)) found.set(spell, labels.entry('spell', ref));
    }
    return [...found].map(([spell, name]) => ({ spell, name }));
  }, [playable, sheet, labels]);
  const storedSummons = play?.state.summons;
  const summons = useMemo(() => storedSummons ?? [], [storedSummons]);
  const [summonRequest, setSummonRequest] = useState<{ spell: SummonSpell; id: number } | null>(null);
  const hasCompanions = companions.length > 0 || companionEdit !== undefined || companionAction !== undefined || summonSpells.length > 0 || summons.length > 0;
  // Magic items that cast spells open the spellbook for characters without spellcasting too
  const itemSpells = useMemo(() => itemSpellGrants(sheet.carried ?? sheet.equipment.items, play?.state.equipped, content, play ? (play.state.attuned ?? []) : undefined).length > 0, [sheet, play, content]);
  const views = useMemo(
    () => sheetTabs(SHEET_PARTS.filter((part) => (part !== 'spells' || hasSpells(sheet) || itemSpells) && (part !== 'companions' || hasCompanions) && !hiddenParts?.includes(part))),
    [sheet, hasCompanions, itemSpells, hiddenParts],
  );
  const has = (part: SheetPart) => views.some((view) => view.parts.includes(part));
  const monsterIndex = useMonsterIndex(companions.length > 0 || summons.length > 0);
  const wanted = props.start && tabOfPart(props.start);
  const start = views.find((view) => view.id === wanted)?.id ?? views[0]?.id ?? 'abilities';
  const [active, setActive] = useState<SheetTab>(start);
  const [query, setQuery] = useState('');
  // The tab before the search moved away from it; restored when the query is cleared
  const before = useRef<SheetTab | null>(null);
  const searchInput = useRef<HTMLInputElement | null>(null);
  const panels = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const { sentinel, stuck } = useStuck(head);
  const [searchOpen, setSearchOpen] = useState(false);

  // Follow the hash on load and on back and forward
  useEffect(() => {
    const sync = () => setActive(tabFromHash(window.location.hash, views) ?? start);
    sync();
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, [views, start]);

  const show = useCallback((tab: SheetTab) => {
    setActive(tab);
    // replaceState keeps the history short and doesn't scroll to an element
    window.history.replaceState(window.history.state, '', tab === start ? window.location.pathname + window.location.search : `#${tab}`);
  }, [start]);

  const select = (tab: SheetTab) => {
    before.current = null;
    // A swipe takes no focus away: fields that store on leaving would lose what was typed
    const typed = document.activeElement;
    if (typed instanceof HTMLElement && panels.current?.contains(typed)) typed.blur();
    chosen.current = true;
    show(tab);
  };
  // The bar stays at the top: the next tab starts below it, not where the last one was left. Measured once the tab
  // stands there: the head above is shorter in the other tabs of a phone, which alone can push their start away
  const chosen = useRef(false);
  useLayoutEffect(() => {
    if (!chosen.current) return;
    chosen.current = false;
    const bar = head.current;
    const mark = sentinel.current;
    if (!bar || !mark || getComputedStyle(bar).position !== 'sticky') return;
    const by = mark.getBoundingClientRect().bottom - bar.getBoundingClientRect().top;
    // A little further than the very edge, so name and vital values show above the bar
    if (by !== 0) scrollerOf(bar).scrollBy({ top: by + 2, behavior: 'instant' });
  }, [active, sentinel]);

  // "At hand" leads to an entry's card in another tab; the tab may still be loading, so it is looked for a while
  const openEntry = (tab: SheetTab, entry: string) => {
    select(tab);
    let tries = 40;
    const look = () => {
      const card = panels.current?.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entry)}"]`);
      if (!card) {
        // Further down in a list that shows only its first rows
        panels.current?.querySelector<HTMLElement>(`[data-more-entries~="${CSS.escape(entry)}"]`)?.click();
        if (--tries > 0) window.setTimeout(look, 100);
        return;
      }
      card.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
      card.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
      // A spell opens at once, ready to be cast
      card.querySelector<HTMLElement>('[data-open-entry]')?.click();
    };
    requestAnimationFrame(look);
  };

  // Search index: every entry with its name in all languages (the other languages load with the first search)
  const searching = query !== '';
  const searchShown = searchOpen || searching;
  const languages = useAllTranslations(searching);
  const [buildSheetIndex, setBuildSheetIndex] = useState(searchIndex.ready);
  useEffect(() => {
    if (!searching || buildSheetIndex) return;
    let active = true;
    searchIndex.fetch().then(
      (build) => active && setBuildSheetIndex(() => build),
      (err: unknown) => active && reportFailure(err, false),
    );
    return () => {
      active = false;
    };
  }, [searching, buildSheetIndex]);
  const index = useMemo(() => {
    if (!searching || !buildSheetIndex) return null;
    const locales = languages.map(({ locale, dictionary: localeDictionary }) => ({
      locale,
      dictionary: localeDictionary,
      labels: locale === lang ? labels : createRulesLabels(localeDictionary, locale, content, references),
    }));
    return buildSheetIndex({
      sheet,
      content,
      build,
      story,
      notes,
      playNotes: play?.state.notes,
      limits: play?.limits ?? playLimits(sheet, content, null),
      locales,
      creature: creature?.entries,
      companions: [...companions, ...summons].map((companion) => ({ id: companion.id, names: companionSearchNames(companion, monsterIndex), notes: play?.state.companions?.[companion.id]?.notes ?? '' })),
    });
  }, [searching, buildSheetIndex, languages, sheet, content, build, story, notes, play?.state.notes, play?.state.companions, play?.limits, labels, lang, references, companions, summons, monsterIndex, creature?.entries]);
  const result = useMemo(() => (index ? searchSheet(index, query, lang) : EMPTY_RESULT), [index, query, lang]);
  const hits = useMemo(() => hitsPerTab(result.tabCounts, views), [result, views]);
  const total = [...hits.values()].reduce((sum, count) => sum + count, 0);

  // Show the first tab with hits when the active one has none; go back once the query is cleared
  useEffect(() => {
    if (!result.active) {
      if (before.current) show(before.current);
      before.current = null;
      return;
    }
    if ((hits.get(active) ?? 0) > 0) return;
    const first = views.find((view) => (hits.get(view.id) ?? 0) > 0)?.id;
    if (!first) return;
    before.current ??= active;
    show(first);
  }, [result, hits, active, views, show]);

  // Ctrl+F (Cmd+F) focuses the sheet search; in the field it opens the browser search
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return;
      if (document.activeElement === searchInput.current) return;
      event.preventDefault();
      flushSync(() => setSearchOpen(true));
      searchInput.current?.focus();
      searchInput.current?.select();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Enter jumps to the first hit that can be clicked, Escape closes an empty field
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && !searching) setSearchOpen(false);
    if (event.key !== 'Enter' || !result.active) return;
    event.preventDefault();
    panels.current?.querySelector<HTMLElement>(`#${CSS.escape(panelId(ID_PREFIX, active))} button:not([disabled])`)?.focus();
  };

  const tabs = views.map(
    ({ id, name }): TabItem<SheetTab> => ({
      id,
      label: t.tabs[name],
      icon: TAB_ICONS[name],
      count: result.active ? (hits.get(id) ?? 0) : undefined,
      disabled: result.active && !hits.get(id),
    }),
  );
  const panel = (tab: SheetTab, children: ReactNode) => (
    <div key={tab} {...tabPanelProps(ID_PREFIX, tab, active === tab)} className="pt-5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-strong focus-visible:ring-offset-4 focus-visible:ring-offset-canvas">
      {active === tab && children}
    </div>
  );
  const searchValue = useMemo(() => ({ result }), [result]);

  return (
    <SheetSearchContext.Provider value={searchValue}>
      <section>
        <div ref={sentinel} aria-hidden="true" />
        <div ref={head} className="realm-sheet-bar" data-stuck={stuck || undefined}>
          {brief && (
            <div className="realm-sheet-bar__brief" aria-hidden="true">
              <span className="min-w-0 truncate font-serif text-lg font-medium text-heading">{brief.name}</span>
              {brief.values && (
                <span className="shrink-0">
                  <BriefValues brief={brief.values} dictionary={dictionary} />
                </span>
              )}
            </div>
          )}
          <div className="flex items-center gap-1">
            <Tabs tabs={tabs} value={active} onChange={select} label={t.tabsLabel} compact="others" idPrefix={ID_PREFIX} className="min-w-0 flex-1" />
            <button
              type="button"
              className="realm-btn realm-btn--icon shrink-0"
              aria-label={searchShown ? s.close : s.label}
              title={searchShown ? s.close : touch ? s.label : s.placeholder}
              aria-expanded={searchShown}
              onClick={() => {
                if (searchShown) {
                  setQuery('');
                  setSearchOpen(false);
                } else {
                  flushSync(() => setSearchOpen(true));
                  searchInput.current?.focus();
                }
              }}
            >
              <Icon name={searchShown ? 'close' : 'search'} />
            </button>
          </div>
          {searchShown && (
            <div className="pt-1 pb-2">
              <SearchField
                label={s.label}
                hideLabel
                value={query}
                onChange={setQuery}
                placeholder={touch ? s.placeholderTouch : s.placeholder}
                clearLabel={s.clear}
                onKeyDown={onSearchKey}
                onFocus={() => void searchIndex.fetch().catch(() => undefined)}
                inputRef={searchInput}
              />
            </div>
          )}
          <p className="sr-only" role="status" aria-live="polite">
            {result.active ? formatMessage(s.results, { count: total }) : ''}
          </p>
        </div>
        <TabSwipe area={panels} tabs={tabs} value={active} onChange={select} />
        <div ref={panels} className="realm-swipe-area pb-5">
          {notices && <div className="space-y-4 pt-5 empty:hidden">{notices}</div>}
          {result.active && total === 0 ? (
            <p className="pt-5 text-sm text-fg-muted">{formatMessage(s.none, { query: query.trim() })}</p>
          ) : (
            <>
              {toolbar && ROLL_TABS.has(active) && <div className="pt-4">{toolbar(active)}</div>}
              {has('abilities') && panel('abilities', <AbilitiesTab sheet={sheet} labels={labels} dictionary={dictionary} lang={lang} userId={userId} roller={roller} hand={play && !creature ? { content, state: play.state, onOpen: openEntry } : undefined} />)}
              {has('actions') && panel('actions', creature ? creature.actions : <ActionsTab sheet={sheet} content={content} labels={labels} dictionary={dictionary} roller={roller} play={play} inventory={inventory} />)}
              {has('spells') && panel('spells', <SpellbookTab
                    sheet={sheet}
                    build={build}
                    lang={lang}
                    content={content}
                    labels={labels}
                    dictionary={dictionary}
                    roller={roller}
                    play={play}
                    spellbookEdit={spellbookEdit}
                    restOnly={restOnly}
                    onSummon={(spell) => {
                      setSummonRequest({ spell, id: Date.now() });
                      select('companions');
                    }}
                  />)}
              {has('inventory') && panel(
                'inventory',
                <>
                {creature?.gear}
                <InventoryTab
                  sheet={sheet}
                  content={content}
                  labels={labels}
                  dictionary={dictionary}
                  lang={lang}
                  ledger={inventory}
                  portrait={portrait}
                  roller={roller}
                  companions={companions}
                  equipment={
                    play
                      ? {
                          equipped: play.state.equipped,
                          onChange: (equipped) => undoable(play, (now) => setEquipped(now, equipped)),
                          onHeal: (amount) => play.onChange((now) => heal(now, play.limits, amount)),
                          packs: play.state.packs,
                          onPacks: (packs) => play.onChange(setPacks(play.state, packs)),
                          sustenance: play.state.sustenance,
                          liquids: play.state.liquids,
                          stowedFuel: play.state.stowedFuel,
                          doses: play.state.doses,
                          exhaustion: play.state.exhaustion ?? 0,
                          onLife: (patch) => undoable(play, (now) => {
                            let next = now;
                            if (patch.sustenance) next = setSustenance(next, patch.sustenance);
                            if (patch.liquids) next = setLiquids(next, patch.liquids);
                            if (patch.exhaustion !== undefined) next = setExhaustion(next, patch.exhaustion);
                            if (patch.equipped) next = setEquipped(next, patch.equipped);
                            if (patch.packs) next = setPacks(next, patch.packs);
                            if (patch.fuel) next = setStowedFuel(next, patch.fuel.ref, patch.fuel.hours);
                            if (patch.doses) next = setDoses(next, patch.doses.ref, patch.doses.left);
                            for (const condition of patch.cures ?? []) next = setCondition(next, condition, false);
                            if (patch.heal) next = heal(next, play.limits, patch.heal);
                            return next;
                          }),
                          attuned: play.state.attuned ?? [],
                          onAttune: (ref, attuned) => play.onChange(setAttuned(play.state, ref, attuned)),
                        }
                      : undefined
                  }
                />
                </>,
              )}
              {(has('features') || has('persona')) &&
                panel(
                  'features',
                  // The person in short, what the character can do, then the longer texts
                  <div className="space-y-6">
                    {has('persona') && <PersonaFacts build={build} content={content} story={story} labels={labels} dictionary={dictionary} />}
                    {has('features') && <FeaturesTab sheet={sheet} content={content} labels={labels} dictionary={dictionary} />}
                    {has('persona') && (
                      <PersonaStory
                        story={story}
                        notes={notes}
                        dictionary={dictionary}
                        playNotes={play ? { value: play.state.notes ?? '', onChange: (value) => play.onChange(setPlayNotes(play.state, value)), ...(sheet.creature ? { max: COMPANION_PLAY_LIMITS.notes } : {}) } : undefined}
                        persona={persona}
                      />
                    )}
                  </div>,
                )}
              {has('companions') &&
                panel(
                  'companions',
                  <CompanionsTab
                    companions={companions}
                    dictionary={dictionary}
                    lang={lang}
                    userId={userId}
                    play={play ? { state: play.state, onChange: play.onChange } : undefined}
                    edit={companionEdit}
                    summonSpells={summonSpells}
                    summonRequest={summonRequest}
                    action={companionAction}
                  />,
                )}
            </>
          )}
        </div>
        {/* The sheet shows SRD texts in every tab (features, spells, items, conditions): one notice for all (audit WP-07) */}
        <SheetSrdNotice dictionary={dictionary} sheet={sheet} content={content} className="pt-3" />
      </section>
    </SheetSearchContext.Provider>
  );
}
