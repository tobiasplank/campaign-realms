/**
 * The playable sheet shared by the character page and NPC pages: play state
 * (hit points, uses, rests, conditions), the roller and the sheet tabs.
 * Where the play state is stored is up to the page (`store`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { later } from '../base/Later';
import { WearerContext } from '../character/wearer';
import { wearerOf } from '../../lib/items/wearers';
import { ItemCareContext, useItemCare } from '../character/useItemCare';
import { RepairOffersContext, useRepairLink, useRepairOffers } from '../character/useRepairOffers';
import { PortraitDropProvider } from './itemDrag';
import { castOptions, castWith, itemSpellGrants, optionFor, spellbookEntries, type CastWay } from '../../lib/play/spellbook';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import Toggle from '../base/Toggle';
import CharacterSheetTabs from '../character/sheet/CharacterSheetTabs';
import type { SheetPersona } from '../character/sheet/PersonaStory';
import CoreStats, { ArmorValue } from '../character/sheet/CoreStats';
import type { HeadParts } from '../character/CharacterHeader';
import SheetLayout from '../character/SheetLayout';
import type { InventoryLedgerView } from '../character/useInventoryLedger';
import type { RulesLabels } from '../character/labels';
import type { CompanionEdit } from '../character/sheet/CompanionsTab';
import type { SpellbookEdit } from '../character/sheet/CopySpell';
import type { Locale } from '../../i18n';
import '../../i18n/parts/characters';
import type { TranslationDictionary } from '../../i18n/en';
import type { SectionHandle, SectionValues } from '../../lib/characters/client';
import type { RulesContent } from '../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../lib/rules/srd521/types';
import { deriveCharacterSheet } from '../../lib/rules/srd521/derive';
import { wornFromState } from '../../lib/play/equipment';
import { sheetContextOf } from '../../lib/items/carried';
import { resolveBuild } from '../../lib/rules/srd521/choices';
import RestQuestion, { type RestAbout } from './RestQuestion';
import { restSwapSlots, withRestChoices } from '../../lib/rules/srd521/restChoices';
import type { RestKind } from '../../lib/srd/schema';
import { dailyNeeds } from '../../lib/items/load';
import { endRestDice } from '../../lib/rests/take';
import { closeRestWindow, currentHp, emptyPlayState, heal, isDead, keepCompanions, openRestWindow, openedPlayState, parsePlayState, playLimits, restWindowOf, setCondition, setExhaustion, withoutOwnXp, type CharacterPlayState, type PlayLimits, type RestWindow } from '../../lib/play/state';
import { speedWithConditions } from '../../lib/play/conditions';
import PlayPanel from './PlayPanel';
import { RollModeSwitch } from './playParts';
import ConditionsBar from './ConditionsBar';
import { showSheetConflict } from './ownPlayState';
import { useFittedPlay } from './useFittedPlay';
import { useSettledChoices } from './useSettledChoices';
import { useExternal, type ExternalState } from './useExternal';
import { usePlayState, type HeardRevision, type PlayStateRebase, type PlayStateStore, type PlayStateWriter } from './usePlayState';
import type { EncounterLinkTarget } from '../encounters/useEncounterLink';
import { SheetFightContext, type SheetFight } from './SheetFight';
import { encodeSheetAct, SHEET_ACT_MAX, sheetActTarget } from '../../lib/encounters/sheetAct';
import { storeHandoff } from '../../lib/ui/handoff';
import { useAskedRolls } from './useAskedRolls';
import { useOwnRoller } from './useOwnRoller';
import type { Roller, RollConditions } from './useRoller';
import { useSupplies } from '../character/useSupplies';
import { useOwnerPlayRequests, type PlayRequestLink } from './usePlayRequests';
import type { RollAsk } from '../../lib/play/requests';

// Loaded when they are shown (fix plan S8)
const RestChoicesPanel = later(() => import('./RestChoicesPanel'), { spinner: true });
const RollCard = later(() => import('./RollCard'));
const EncounterLink = later(() => import('../encounters/EncounterLink'));
const AskedRolls = later(() => import('./AskedRolls'));
const RepairOfferDialog = later(() => import('../character/sheet/RepairOfferDialog'));

/** The opened sections the playable sheet needs */
export interface PlayOpened {
  sheet: SectionValues['sheet'] | null;
  story: SectionValues['story'] | null;
  state: { value: CharacterPlayState; handle: SectionHandle } | null;
  /** The stored play state exists but can't be read */
  stateDamaged: boolean;
}

/** Play state, limits, active conditions and roller of a complete character */
export interface PlaySessionValue {
  play: PlayStateStore;
  /** The sheet at the table: the approved build with the choices changed after Long Rests */
  sheet: CharacterSheet;
  /** What the rules let the build change after a short or long rest: only prepared spells, or also (or only) other choices; null for nothing */
  restSwaps: Record<RestKind, RestAbout | null>;
  limits: PlayLimits;
  roller: Roller;
  conditions: RollConditions;
  /** No Dungeon Master above the reader here (DM roles, NPC pages, characters outside a campaign): it may correct a death (S0, B1) */
  correctsDeath: boolean;
  /** Name the browser's windows share this play state under; null where they don't */
  channel: string | null;
  /** Whether the character fights in the running encounter; null while nobody knows */
  fighting: boolean | null;
}

/**
 * Holds the play state once the sections are open, for the head and the tabs.
 */
export function PlaySession({
  keyVersion,
  writable,
  store,
  rebase,
  heard = null,
  userId,
  opened,
  sheet,
  sheetRevision,
  content,
  dictionary,
  name,
  dropOwnXp,
  encounterLink = null,
  requestLink = null,
  askRoll,
  external,
  lang,
  channel,
  fightHref = null,
  children,
}: {
  /** The campaign's fight page: while the character fights, its cards act there (S2) */
  fightHref?: string | null;
  /** The owner's page: shares the play state with the browser's other pages of the character (`character:<id>`, S2) */
  channel?: string;
  /** The page's language (names of re-roll traits) */
  lang: Locale;
  /** The owner in a campaign: applies what DM roles changed and shows the rolls they ask for */
  requestLink?: PlayRequestLink | null;
  /** DM roles at a player's sheet: rolls become requests to the player instead of being rolled */
  askRoll?: (ask: RollAsk) => void;
  /** A newer play state from elsewhere (DM roles: the owner stored one); changes made here since stay on top */
  external?: ExternalState | null;
  /** In a campaign: books changes from the running encounter and reports hit points (phase P6b) */
  encounterLink?: EncounterLinkTarget | null;
  /** The character plays in a campaign: its own XP lapse (plan section 12.2) */
  dropOwnXp: boolean;
  /** Key version for a new play state section */
  keyVersion: number;
  /** False while the sections can't be written (rekey pending) */
  writable: boolean;
  store: PlayStateWriter;
  /** The owner, and whoever plays an NPC: how changes go on top of what another device stored */
  rebase?: PlayStateRebase<CharacterPlayState>;
  /** NPCs: the revision of the play state the page last loaded (`usePlayState`) */
  heard?: HeardRevision;
  /** Who rolls (roll log) */
  userId: string;
  opened: PlayOpened;
  sheet: CharacterSheet;
  /** The revision `sheet` was stored with, which goes up when a DM role changes it live; null for an NPC (`playLimits`) */
  sheetRevision: number | null;
  content: RulesContent;
  dictionary: TranslationDictionary;
  name: string;
  children: (session: PlaySessionValue) => ReactNode;
}) {
  const own = useMemo(() => playLimits(sheet, content, sheetRevision), [sheet, content, sheetRevision]);
  const stored = usePlayState({
    keyVersion,
    // Play state of companions no longer on the sheet is dropped with the next save
    initial: keepCompanions(openedPlayState(opened.state?.value ?? emptyPlayState(), own), (opened.sheet?.companions ?? []).map((companion) => companion.id)),
    handle: opened.state?.handle ?? null,
    limits: own,
    // A damaged section can't be replaced (its key grant stays); a pending rekey changes the key version
    enabled: !opened.stateDamaged && writable,
    store,
    onConflict: (own) => showSheetConflict(dictionary, own),
    ...(rebase ? { rebase, heard } : {}),
    ...(channel ? { channel, parse: parsePlayState } : {}),
  });
  const { update, leader } = stored;
  // DM roles store nothing here: `external` fits what the owner stored
  const { state, limits } = useFittedPlay(stored, own, opened.state?.value, !opened.stateDamaged && writable && !askRoll);
  const play = { ...stored, state };
  const [fighting, setFighting] = useState<boolean | null>(encounterLink ? null : false);
  const characterId = encounterLink?.characterId ?? null;
  const fight = useMemo<SheetFight | null>(
    () =>
      fighting && fightHref && characterId
        ? {
            act: (act) => {
              storeHandoff(sheetActTarget(characterId), encodeSheetAct(act), SHEET_ACT_MAX);
              window.location.assign(fightHref);
            },
          }
        : null,
    [fighting, fightHref, characterId],
  );
  const { roller: ownRoller, conditions } = useOwnRoller({ userId, name, lang, dictionary, sheet, state, limits, update, writable: !opened.stateDamaged && writable });
  // DM roles never roll for a player: each roll goes to the player as a request
  const roller = useMemo<Roller>(
    () =>
      askRoll
        ? {
            ...ownRoller,
            asks: true,
            d20: (kind, label, modifier, ability, skill) => {
              askRoll({ type: 'd20', kind, label, modifier, ...(ability ? { ability } : {}), ...(skill ? { skill } : {}) });
              return null;
            },
            formula: (kind, label, formula, options) => {
              askRoll({
                type: 'formula',
                kind,
                label,
                formula,
                ...(options?.critical ? { critical: true } : {}),
                ...(options?.percent !== undefined ? { percent: options.percent } : {}),
                ...(options?.then ? { then: options.then } : {}),
              });
              return null;
            },
          }
        : ownRoller,
    [ownRoller, askRoll],
  );
  // Every window shows them, not only the one that stores
  const asked = useAskedRolls({ link: requestLink, stateKey: play.sectionKey, enabled: !opened.stateDamaged && writable });
  const build = opened.sheet?.build ?? null;
  useSettledChoices(stored, build, content, own.sheet, !opened.stateDamaged && writable && !askRoll);
  const { rested } = useOwnerPlayRequests({
    link: requestLink,
    stateKey: play.sectionKey,
    state,
    limits,
    update,
    taken: play.taken,
    enabled: !opened.stateDamaged && writable && leader,
    settled: play.settled,
    changedText: dictionary.characters.play.requests.changed,
    rests: encounterLink && build ? { identity: encounterLink.identity, sheet, build, content } : null,
  });
  // In a campaign the play state is stored right away, so DM roles can see the sheet at the table
  const begun = useRef(false);
  useEffect(() => {
    if (begun.current || !requestLink || opened.state || opened.stateDamaged || !writable || !leader) return;
    begun.current = true;
    update(state);
  }, [requestLink, opened.state, opened.stateDamaged, writable, leader, update, state]);
  // Whoever fights is done resting: Hit Point Dice of the group's rest no longer wait
  const restDiceEnd = fighting === true && !!state.groupRest?.dice && !opened.stateDamaged && writable && leader && rested;
  useEffect(() => {
    if (restDiceEnd) update((now) => endRestDice(now), true);
  }, [restDiceEnd, update]);
  useExternal(external ?? null, limits, update);
  useEffect(() => {
    if (dropOwnXp && state.xp !== undefined && !opened.stateDamaged && writable) update(withoutOwnXp(state));
  }, [dropOwnXp, state, update, opened.stateDamaged, writable]);
  // Limits stay on the approved sheet; only the picks (spells, masteries) follow the rest choices
  // Worn armor and Shield (paper doll) decide Armor Class once the player used a slot
  const worn = useMemo(
    () => wornFromState(state.equipped, sheet.carried ?? sheet.equipment.items, !!sheet.itemConditions, (ref) => content.get('item', ref)),
    [state.equipped, sheet, content],
  );
  const playSheet = useMemo(() => {
    if (!build) return sheet;
    const effective = state.restChoices ? withRestChoices(build, state.restChoices, content, state.restBase, own.sheet) : build;
    // Items that require Attunement work only while attuned (play state)
    return deriveCharacterSheet(effective, content, { ...sheetContextOf(sheet), ...(worn ? { worn } : {}), attuned: state.attuned ?? [] });
  }, [build, state.restChoices, state.restBase, own.sheet, state.attuned, content, sheet, worn]);
  const restSwaps = useMemo(() => {
    const resolved = build ? resolveBuild(build, content) : null;
    const of = (rest: RestKind): PlaySessionValue['restSwaps'][RestKind] => {
      const swaps = resolved ? restSwapSlots(resolved, content, rest) : [];
      if (swaps.length > 0 && swaps.every(({ slot }) => slot.kind === 'cantrip')) return 'cantrips';
      return swaps.length === 0 ? null : swaps.every(({ slot }) => slot.kind === 'spell' || slot.kind === 'cantrip') ? 'spells' : 'choices';
    };
    return { short: of('short'), long: of('long') };
  }, [build, content]);
  return (
    <SheetFightContext.Provider value={fight}>
      {children({ play, sheet: playSheet, restSwaps, limits, roller, conditions, correctsDeath: !requestLink, channel: channel ?? null, fighting })}
      {/* Automatic bookings run on the one page that stores (S2) */}
      {encounterLink && (
        <EncounterLink
          link={encounterLink}
          state={state}
          update={update}
          limits={limits}
          enabled={!opened.stateDamaged && writable && leader && rested}
          settled={play.settled}
          dictionary={dictionary}
          onFighting={setFighting}
        />
      )}
      {requestLink && asked.asks.length > 0 && <AskedRolls userId={userId} asks={asked.asks} onTake={asked.take} roller={ownRoller} onHeal={(amount) => update((now) => heal(now, limits, amount))} character={null} dictionary={dictionary} />}
    </SheetFightContext.Provider>
  );
}

/** The head with hit points and core values beside the clickable tabs */
export function PlayableSheet({
  session,
  opened,
  content,
  labels,
  dictionary,
  lang,
  userId,
  companionEdit,
  profileHref,
  spellbookEdit,
  spellsAfterRest = false,
  restsForPlayer = false,
  inventory,
  portrait,
  companionAction,
  countsWear = true,
  persona,
  name,
  head,
  afterHead,
}: {
  name: string;
  /** Renders the sheet's head with what belongs to playing in it */
  head: (parts: HeadParts) => ReactNode;
  /** Between the tabs and their content (notices of the page) */
  afterHead?: ReactNode;
  /**
   * Whether this browser counts automatic wear. Only the owner's: in the DM
   * view of a player's character the owner's browser books the same hits
   * (audit WP-05, F-A9c-3).
   */
  countsWear?: boolean;
  /** NPC pages: story and notes of the persona tab */
  persona?: SheetPersona;
  /** Another action in the Companions tab (DM roles: assign a companion) */
  companionAction?: ReactNode;
  /** The portrait in the middle of the paper doll (inventory tab) */
  portrait?: ReactNode;
  companionEdit?: CompanionEdit;
  profileHref?: string;
  spellbookEdit?: SpellbookEdit;
  /** The campaign lets this reader change prepared spells only after a rest (src/lib/campaign/spellRule.ts); never set for DM roles */
  spellsAfterRest?: boolean;
  /** The same rule holds for the member who plays the character: a rest started here leaves them their choices */
  restsForPlayer?: boolean;
  inventory: InventoryLedgerView | null;
  session: PlaySessionValue;
  opened: PlayOpened;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: Locale;
  userId: string;
}) {
  const t = dictionary.characters.play;
  const { play, limits, roller, conditions, restSwaps } = session;
  const sheet = session.sheet;
  const [restOpen, setRestOpen] = useState<RestKind | null>(null);
  const [restCount, setRestCount] = useState(0);
  // A rest only asks, in one quiet line; the choices open when the player wants to change something
  const [restAsk, setRestAsk] = useState<RestKind | null>(null);
  // The picks at that rest: closing the choices and opening them again doesn't start their limits anew
  const [restSince, setRestSince] = useState<RestWindow>();
  const askRest = (rest: RestKind) => {
    setRestOpen(null);
    setRestAsk(rest);
    setRestSince(restWindowOf(play.state, rest));
  };
  const hideRest = (rest: RestKind) => {
    setRestOpen(null);
    setRestAsk(rest);
  };
  const openRest = (rest: RestKind) => {
    setRestAsk(null);
    setRestOpen(rest);
    setRestCount((count) => count + 1);
  };
  const build = opened.sheet?.build ?? null;
  // Under the campaign's rule the open choices stand in the play state, so they wait on every device and also after a rest a DM role started
  const supplies = useSupplies();
  const waits = spellsAfterRest ? play.state.restWindow : undefined;
  const shown = spellsAfterRest ? (waits && restOpen ? waits.rest : null) : restOpen;
  const asked = spellsAfterRest ? (waits && !restOpen ? waits.rest : null) : restAsk;
  const answered = () => {
    setRestAsk(null);
    setRestOpen(null);
    if (waits) play.update(closeRestWindow(play.state));
  };
  const afterRest = (rest: RestKind, state: CharacterPlayState) => ((spellsAfterRest || restsForPlayer) && restSwaps[rest] ? openRestWindow(state, rest) : state);
  // The spellbook changes nothing itself then: until the player has answered it leads to the choices
  const restTurn = shown ?? asked;
  const restOnly = !spellsAfterRest ? null : { open: restTurn && restSwaps[restTurn] ? () => openRest(restTurn) : null };
  const playProps = { state: play.state, limits, onChange: play.update };
  const speed = speedWithConditions(sheet.speed, conditions.active, conditions.exhaustion);
  // Whom items made "only for" someone meet here (house rule)
  const itemWearer = useMemo(() => (build ? { wearer: wearerOf(build, sheet.size, inventory?.characterId ?? null), lang } : null), [build, sheet.size, inventory?.characterId, lang]);
  const itemName = useCallback((ref: string) => labels.entry('item', ref), [labels]);
  const care = useItemCare({ sheet, content, ledger: inventory, state: play.state, update: play.update, taken: play.taken, roller, dictionary, itemName, stopped: play.stopped, countsWear, channel: session.channel });
  // Repair offers between characters (phase R): this browser answers offers for the character and spends its own casts
  const latestPlay = useRef(play);
  latestPlay.current = play;
  const spendSpell = useCallback(
    (spell: string, way?: CastWay): boolean => {
      const current = latestPlay.current;
      const grants = itemSpellGrants(sheet.carried ?? sheet.equipment.items, current.state.equipped, content, current.state.attuned ?? []);
      const entry = spellbookEntries(sheet, content, grants).find((candidate) => candidate.ref === spell);
      if (!entry) return false;
      if (entry.level === 0) return true;
      // The way the caster chose, never a higher level in its place
      const options = castOptions(entry, current.state, limits);
      const option = way ? optionFor(options, way) : options[0];
      if (!option) return false;
      current.update(castWith(current.state, limits, option));
      return true;
    },
    [sheet, content, limits],
  );
  const repairOffers = useRepairOffers({ link: useRepairLink(), enabled: countsWear, content, care, labels, dictionary, spend: spendSpell });
  const parts: HeadParts = {
    vitals: (
      <PlayPanel
        state={play.state}
        limits={limits}
        onChange={play.update}
        roller={roller}
        dictionary={dictionary}
        labels={labels}
        armor={<ArmorValue sheet={sheet} labels={labels} dictionary={dictionary} />}
        afterRest={afterRest}
        onLongRest={restSwaps.long ? () => askRest('long') : undefined}
        onShortRest={restSwaps.short ? () => askRest('short') : undefined}
        restChoices={(rest, close) => {
          const about = build && restSwaps[rest];
          return about
            ? {
                about,
                open: () => {
                  close();
                  openRest(rest);
                },
              }
            : null;
        }}
        correctsDeath={session.correctsDeath}
        dayNeeds={supplies.food ? { ...dailyNeeds(sheet.size), conSave: sheet.abilities.con.save } : undefined}
      />
    ),
    status: (
      <>
        <ConditionsBar
          row
          lang={lang}
          set={play.state.conditions ?? []}
          onSet={(condition, on) => play.update(setCondition(play.state, condition, on))}
          exhaustion={{ level: play.state.exhaustion ?? 0, onChange: (level) => play.update(setExhaustion(play.state, level)) }}
          active={conditions.active}
          dictionary={dictionary}
          disabled={isDead(play.state)}
        />
        <div className="flex items-center gap-3">
          <Icon name="star" className="text-fg-secondary" />
          <Toggle className="flex-1" checked={play.state.inspiration} onChange={(inspiration) => play.update((now) => ({ ...now, inspiration }))} label={t.inspiration} size="sm" />
        </div>
      </>
    ),
    values: <CoreStats sheet={sheet} labels={labels} dictionary={dictionary} roller={roller} speed={speed} />,
    brief: { hp: currentHp(play.state, limits), max: limits.maxHp, temp: play.state.tempHp, armor: sheet.armorClass.value },
  };
  return (
    <WearerContext.Provider value={itemWearer}>
    <ItemCareContext.Provider value={care}>
    <RepairOffersContext.Provider value={repairOffers}>
    <PortraitDropProvider>
      {care && repairOffers && repairOffers.incoming.length > 0 && <RepairOfferDialog offers={repairOffers} care={care} labels={labels} dictionary={dictionary} />}
      <RollCard dictionary={dictionary} />
      <SheetLayout head={head(parts)} down={currentHp(play.state, limits) <= 0}>
      {opened.stateDamaged && <Alert tone="warning">{t.stateDamaged}</Alert>}
      {play.failed && <Alert tone="danger">{t.saveFailed}</Alert>}
      {asked && build && restSwaps[asked] && (
        <RestQuestion about={restSwaps[asked]} others={roller.asks} onChange={() => openRest(asked)} onKeep={answered} dictionary={dictionary} />
      )}
      {shown && build && (
        // A new rest starts a new panel: its limits count from the picks at that rest
        <RestChoicesPanel key={`${shown}-${restCount}-${JSON.stringify(waits)}`} rest={shown} since={waits ?? restSince} build={build} sheetRevision={limits.sheet} state={play.state} onChange={play.update} onClose={answered} onHide={() => hideRest(shown)} content={content} labels={labels} dictionary={dictionary} />
      )}
      <CharacterSheetTabs
        sheet={sheet}
        build={build}
        story={opened.story}
        notes={opened.sheet?.notes ?? ''}
        references={opened.sheet?.references}
        content={content}
        labels={labels}
        dictionary={dictionary}
        lang={lang}
        userId={userId}
        roller={roller}
        play={playProps}
        toolbar={(tab) => <RollModeSwitch plain={tab === 'spells'} roller={roller} dictionary={dictionary} conditions={conditions} lang={lang} />}
        companions={opened.sheet?.companions ?? []}
        companionEdit={companionEdit}
        profileHref={profileHref}
        spellbookEdit={spellbookEdit}
        restOnly={restOnly}
        inventory={inventory}
        portrait={portrait}
        companionAction={companionAction}
        persona={persona}
        notices={afterHead}
        brief={{ name, values: parts.brief }}
      />
      </SheetLayout>
    </PortraitDropProvider>
    </RepairOffersContext.Provider>
    </ItemCareContext.Provider>
    </WearerContext.Provider>
  );
}

