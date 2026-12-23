/**
 * Encounters pages (phase P5): DM roles prepare encounters (P5c), start a
 * prepared or a quick one and run it (P5d); players follow the running one
 * and roll their own initiative. The running fight lives on its own page
 * (`view` 'fight', plan session one feedback S1); the list page points there. Prepared encounters are DM-only campaign
 * content; running encounters are encrypted events. Everything is
 * decrypted in the browser.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Alert from '../base/Alert';
import Icon from '../base/Icon';
import { SheetLinkProvider } from '../character/SheetLink';
import IdentityGate from '../identity/IdentityGate';
import { getTranslations, type Locale } from '../../i18n';
import type { TranslationDictionary } from '../../i18n/en';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignCharacterRecord, CharacterRecord } from '../../lib/characters/wire';
import type { ContentSource } from '../../lib/rules/srd521/content';
import { loadCharacterSheets, type DerivedSheet } from '../../lib/encounters/initiative';
import { sheetSaves, sheetSpellActions, type SpellAction } from '../../lib/encounters/actions';
import { sheetFeatureActions, type FeatureAction } from '../../lib/encounters/features';
import { itemSpellGrants } from '../../lib/play/spellbook';
import type { Ability } from '../../lib/srd/schema';
import CharacterLink, { type OwnPlay, type PlayBlock } from './CharacterLink';
import { loadNpcCombatStats, sheetAttackOptions } from '../../lib/encounters/npcCombat';
import type { AttackOption, CombatantImage } from '../../lib/encounters/events';
import { loadCombatantImages, loadCreatureTypes, loadNpcPortraits, srdCombatantImage } from '../../lib/encounters/images';
import { useCharacterPortraits } from './useCharacterPortraits';
import { loadStatBlock } from '../../lib/companions/creatures';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { formatMessage } from '../../lib/ui/format';
import { queueToast, showToast } from '../../lib/ui/toast';
import { campOf, PARTICIPANT_LABEL_MAX, participantKey, type EncounterPayload, type EncounterSide, type ParticipantSource, type PreparedParticipant } from '../../lib/encounters/prepared';
import { fightParam, parseFightParam } from '../../lib/world/secret';
import { fightLabelTarget, takeHandoff } from '../../lib/ui/handoff';
import {
  deletePreparedEncounter,
  loadEncounterSources,
  loadPreparedEncounters,
  savePreparedEncounter,
  sourceKey,
  type CombatStats,
  type EncounterSources,
  type OpenEncounter,
  type SourceOption,
} from '../../lib/encounters/sources';
import { appendEvents, EventCheckError, launchEncounter, loadRunningEncounter, type LoadedEncounter, type OutgoingEvent } from '../../lib/encounters/client';
import { buildLaunch, rewardPlan } from '../../lib/encounters/launch';
import { computeReward, factsKey, opponentGroups, opponentsXp, rewardXp } from '../../lib/encounters/reward';
import { difficultyOf, partyBudget, type Difficulty } from '../../lib/encounters/difficulty';
import { concealOpponents, playerView } from '../../lib/encounters/conceal';
import type { HistoryKeep, ReactionSeconds } from '../../lib/encounters/settings';
import { useHiddenRolls } from './useHiddenRolls';
import { DEFAULT_PURSUIT, sheetChase, type ChaseValues } from '../../lib/encounters/pursuit';
import type { LootMode } from '../../lib/encounters/prepared';
import { loadOpponentFacts } from '../../lib/encounters/opponents';
import type { MonsterData } from '../../lib/srd/schema';
import { withTitle } from '../../lib/encounters/note';
import type { OpenNote } from '../../lib/encounters/notes';
import { deriveState, type Combatant, type EncounterState } from '../../lib/encounters/state';
import { storeLootPrefill } from '../../lib/items/loot';
import { fetchCampaignContent, openCampaignContent } from '../../lib/campaignContent/client';
import { usePartyData } from '../campaign/workspace/CampaignParties';
import EncounterWizard, { type Surprise } from './EncounterWizard';
import EncounterList from './EncounterList';
import ParticipantDetails from './ParticipantDetails';
import { useWorldGraph } from '../world/useWorldGraph';
import { useLootContext } from './useLootContext';
import { deleteWikiImage } from '../../lib/wiki/images';
import { parseWorldRef } from '../../lib/world';
import { COMBATANTS_MAX, initChunks, joinChunks, PLACE_MAX, statsChunks, type EncounterResult } from '../../lib/encounters/events';
import { clip } from '../../lib/validate';
import EncounterRun from './EncounterRun';
import EncounterSummary, { addEndMark, useEndMarks } from './EncounterSummary';
import ParticipantPicker from './ParticipantPicker';
import { useNpcBooking } from './useNpcBooking';
import FightHistory from './FightHistory';
import RecentFights from './RecentFights';
import PausedFights from './PausedFights';
import RunningFight from './RunningFight';
import { usePreparedFacts } from './usePreparedFacts';
import { useEncounterNotes, useSpentNotes } from './useEncounterNotes';
import { usePausedFights, type OpenPausedFight } from './usePausedFights';
import { useFightHistory, useReportWriter, type FightHistory as PastFights } from './useFightReports';

interface EncountersAppProps {
  lang: Locale;
  userId: string;
  campaignId: string;
  campaignPublicId: string;
  /** `/campaigns/<public_id>`, for the fight, list and distribution pages */
  campaignBase: string;
  /** 'list': prepared encounters and the end screen; 'fight': the running fight (S1); 'history': ended fights (S1b) */
  view: 'list' | 'fight' | 'history';
  isDm: boolean;
  records: CampaignCharacterRecord[];
  /** The reader's own characters in this campaign */
  ownRecords: CharacterRecord[];
  /** SRD rules content for deriving the character sheets */
  sources: ContentSource[];
  /** The campaign advances by XP: the wizard shows XP and overrides */
  xpUsed: boolean;
  /** Loot mode of encounters saved before P8.3 without their own (the campaign's former option) */
  lootMode: LootMode;
  /** Seconds players have to answer a reaction prompt, 0 for none (module options, G5) */
  reactionSeconds: ReactionSeconds;
  /** Reports of ended fights the campaign keeps (module options, S1b) */
  history: HistoryKeep;
  /** DM roles may roll hidden in a fight (S3; DM roles switch it in the fight) */
  hiddenRolls: boolean;
}

const PREPARED_TABLES = ['campaign_content'] as const;
const RUNNING_TABLES = ['campaign_encounters', 'campaign_encounter_events', 'campaign_keys'] as const;

/** What the DM page shows besides the list: the wizard for a new, an existing or a quick encounter (`?encounter=`) */
type Editing = { id: string | null } | { quick: true; extra?: PreparedParticipant; pursuit?: true } | null;

const ENCOUNTER_PARAM = 'encounter';

const fightHref = (base: string) => `${base}/fight`;
const listHref = (base: string) => `${base}/encounters`;
const historyHref = (base: string) => `${base}/encounters/history`;

function editingFromUrl(): Editing {
  if (typeof window === 'undefined') return null;
  const value = new URLSearchParams(window.location.search).get(ENCOUNTER_PARAM);
  if (value === 'new') return { id: null };
  if (value === 'quick') return { quick: true };
  if (value === 'quick-pursuit') return { quick: true, pursuit: true };
  return value && /^[0-9a-f-]{36}$/.test(value) ? { id: value } : null;
}

/** Puts the wizard into the URL, so a reload keeps it open and Cancel leads back to the list */
function urlFor(editing: Editing): string {
  const base = window.location.pathname;
  if (!editing) return base;
  const value = 'quick' in editing ? (editing.pursuit ? 'quick-pursuit' : 'quick') : (editing.id ?? 'new');
  return `${base}?${ENCOUNTER_PARAM}=${value}`;
}

/** Character sheets the reader can open, derived (initiative, hit points) */
function useCharacterSheets(props: EncountersAppProps, identity: Identity, keys: CampaignKeys | null): ReadonlyMap<string, DerivedSheet> {
  const [sheets, setSheets] = useState<ReadonlyMap<string, DerivedSheet>>(new Map());
  useEffect(() => {
    if (!keys) return;
    let active = true;
    loadCharacterSheets({ campaignId: props.campaignId, keys, identity, sources: props.sources, own: props.ownRecords, shared: props.isDm ? props.records : [] })
      .then((loaded) => active && setSheets(loaded))
      .catch((err) => console.error('[encounters] Reading the sheets failed:', err));
    return () => {
      active = false;
    };
  }, [props.campaignId, props.sources, props.ownRecords, props.records, props.isDm, identity, keys]);
  return sheets;
}

/** Weapon attacks, spells, saves and armor class from the derived sheets (phase P6c, E5) */
function useSheetCombat(sheets: ReadonlyMap<string, DerivedSheet>, dictionary: TranslationDictionary, lang: string, ownPlay: ReadonlyMap<string, OwnPlay>) {
  // Item spells count what the owner wears (S2); only the reader's own characters have a play state here
  const equippedKey = [...ownPlay].map(([id, play]) => `${id}:${JSON.stringify(play.state.equipped ?? {})}`).join('|');
  const spells = useMemo(() => {
    const result = new Map<string, SpellAction[]>();
    for (const [id, { sheet, content }] of sheets) {
      const state = ownPlay.get(id)?.state;
      const grants = itemSpellGrants(sheet.carried ?? sheet.equipment.items, state?.equipped, content, state ? (state.attuned ?? []) : undefined);
      result.set(id, sheetSpellActions(sheet, content, lang, grants));
    }
    return result;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputed when worn items change, not on every play state save
  }, [sheets, lang, equippedKey]);
  const rest = useMemo(() => {
    const attacks = new Map<string, AttackOption[]>();
    const features = new Map<string, FeatureAction[]>();
    const armor = new Map<string, number>();
    const speed = new Map<string, number>();
    const saves = new Map<string, Record<Ability, number>>();
    const chase = new Map<string, ChaseValues>();
    for (const [id, { sheet, content }] of sheets) {
      chase.set(id, sheetChase(sheet));
      armor.set(id, sheet.armorClass.value);
      speed.set(id, sheet.speed);
      saves.set(id, sheetSaves(sheet));
      attacks.set(id, sheetAttackOptions(sheet, content, lang, dictionary.characters.play.unarmedStrike, dictionary.encounters.attack.offHandName));
      features.set(id, sheetFeatureActions(sheet, content, lang, { unarmed: dictionary.characters.play.unarmedStrike, featureAttack: dictionary.encounters.attack.featureAttackName }));
    }
    return { attacks, features, armor, speed, saves, chase };
  }, [sheets, dictionary, lang]);
  return useMemo(() => ({ ...rest, spells }), [rest, spells]);
}

/** Play states of the reader's own characters in the encounter, reported by their links */
function useOwnPlay() {
  const [plays, setPlays] = useState<ReadonlyMap<string, OwnPlay>>(new Map());
  // Own characters whose play state can't be written here, with the reason (S0, B4)
  const [blocked, setBlocked] = useState<ReadonlyMap<string, PlayBlock>>(new Map());
  const report = useCallback((characterId: string, play: OwnPlay | null, reason?: PlayBlock) => {
    setPlays((previous) => {
      if (!play && !previous.has(characterId)) return previous;
      const next = new Map(previous);
      if (play) next.set(characterId, play);
      else next.delete(characterId);
      return next;
    });
    setBlocked((previous) => {
      if (previous.get(characterId) === reason) return previous;
      const next = new Map(previous);
      if (reason) next.set(characterId, reason);
      else next.delete(characterId);
      return next;
    });
  }, []);
  return [plays, report, blocked] as const;
}

/** Characters in ended fights they haven't taken over (plan 20261221_plan_next_stage/02, phase 3) */
const unbookedCharacters = (loaded: LoadedEncounter | null): string[] => (loaded?.unbooked ?? []).map((item) => item.characterId);

/** Links the reader's own characters in running, paused and not yet booked encounters to their play state */
function OwnCharacterLinks({ props, identity, dictionary, sheets, loaded, paused, onPlay }: { props: EncountersAppProps; identity: Identity; dictionary: TranslationDictionary; sheets: ReadonlyMap<string, DerivedSheet>; loaded: LoadedEncounter | null; paused: readonly OpenPausedFight[] | null; onPlay: (characterId: string, play: OwnPlay | null, blocked?: PlayBlock) => void }) {
  const present = useMemo(
    () =>
      new Set(
        [...(loaded?.encounter ? [loaded] : []), ...(paused ?? []).flatMap((fight) => (fight.loaded ? [fight.loaded] : []))].flatMap((fight) =>
          deriveState(fight.events, fight.authority).combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])),
        ).concat(unbookedCharacters(loaded)),
      ),
    [loaded, paused],
  );
  // A link stays for the page's life: opened again, it would start from the play state the page was loaded with
  const linked = useRef(new Set<string>());
  for (const id of present) linked.current.add(id);
  return (
    <>
      {props.ownRecords.map((record) => {
        const derived = sheets.get(record.id);
        return derived && linked.current.has(record.id) ? <CharacterLink key={record.id} campaignId={props.campaignId} record={record} derived={derived} identity={identity} dictionary={dictionary} onPlay={onPlay} /> : null;
      })}
    </>
  );
}

/** The running encounter, reloaded live */
function useRunningEncounter(campaignId: string, identity: Identity) {
  const [loaded, setLoaded] = useState<LoadedEncounter | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    let active = true;
    loadRunningEncounter(campaignId, identity)
      .then((result) => {
        if (!active) return;
        setLoaded(result);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[encounters] Loading the running encounter failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, RUNNING_TABLES, reload, { throttleMs: 250 });
  return { loaded, failed, reload };
}

/** The report of the fight that just ended, once stored: DM roles may have changed title and result since. Until then the note of the open fight counts */
function withReport(state: EncounterState | null, history: PastFights | null, notes: ReadonlyMap<string, OpenNote> | null, encounterId: string | undefined) {
  const report = encounterId ? history?.reports.get(encounterId)?.report : undefined;
  const open = encounterId ? notes?.get(encounterId)?.note : undefined;
  if (state && !report && open) return { state: withTitle(state, open), note: open.note, changed: open.title !== undefined };
  return { state: state && report ? { ...state, title: report.title, result: report.result } : state, note: report?.note, changed: report?.edited !== undefined };
}

/** Fight page without a running fight: back to the list (S1) */
function NoFight({ t, href }: { t: TranslationDictionary['encounters']; href: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-fg-muted">{t.stage.noneRunning}</p>
      {href && (
        <a className="realm-btn realm-btn--secondary realm-btn--sm" href={href}>
          {t.stage.toList}
        </a>
      )}
    </div>
  );
}

function DmEncounters({ identity, dictionary, ...props }: EncountersAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters;
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [prepared, setPrepared] = useState<OpenEncounter[] | null>(null);
  const [sources, setSources] = useState<EncounterSources | null>(null);
  const [failed, setFailed] = useState(false);
  const [editing, setEditingState] = useState<Editing>(editingFromUrl);
  const setEditing = useCallback((next: Editing) => {
    setEditingState(next);
    window.history.replaceState(null, '', urlFor(next));
  }, []);
  const [starting, setStarting] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  const parties = usePartyData(props.campaignId, identity, props.lang);
  const portraits = useCharacterPortraits(props.records, keys);
  /** The picture of a monster or NPC again, after a DM role hid it (G1) */
  const pictureFor = useCallback(
    async (item: Combatant): Promise<CombatantImage | null> => {
      if (item.npcId && keys) {
        const portrait = (await loadNpcPortraits(props.campaignId, keys, identity)).get(item.npcId);
        return portrait ? { portrait } : null;
      }
      if (item.source?.startsWith('srd:')) return srdCombatantImage((await loadStatBlock(item.source.slice(4)))?.image);
      return null;
    },
    [keys, props.campaignId, identity],
  );
  const { graph, reload: reloadGraph } = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const running = useRunningEncounter(props.campaignId, identity);
  const paused = usePausedFights(props.campaignId, identity, running.loaded);
  const { notes, reload: reloadNotes } = useEncounterNotes(props.campaignId, keys, identity);
  // Items and stages for the loot step and for the loot of a won fight
  const lootContext = useLootContext(props.campaignId, editing || running.loaded?.encounter ? keys : null, identity, props.sources, dictionary, props.lang);
  useNpcBooking({ campaignId: props.campaignId, identity, keys, loaded: running.loaded, sources: props.sources, enabled: true });
  const sheets = useCharacterSheets(props, identity, keys);
  const initiativeMods = useMemo(() => new Map([...sheets].map(([id, derived]) => [id, derived.sheet.initiative])), [sheets]);
  const [ownPlay, reportPlay, blockedPlay] = useOwnPlay();
  const combat = useSheetCombat(sheets, dictionary, props.lang, ownPlay);
  // Encounters saved before P8.3 without their own loot mode keep the campaign's former one
  const lootDefault = props.lootMode;
  const [hiddenRolls, changeHiddenRolls] = useHiddenRolls(props.campaignId, props.hiddenRolls, t.settings.failed);

  /**
   * Loot and XP of a won fight for the distribution page (phases L4, E2):
   * planned loot or the gear of the defeated, extra loot, the generator in
   * automatic mode. DM roles confirm it there before players get anything.
   */
  /** XP, gear and values of the defeated opponents (SRD monsters and campaign creatures) */
  const defeatedFacts = useCallback(
    async (state: EncounterState, campaignKeys: CampaignKeys) => {
      const defeated = state.combatants.filter((item) => item.kind !== 'pc' && item.side === 'enemies' && item.health === 'defeated');
      const srdItems = (lootContext?.items ?? []).flatMap((item) => (item.slug ? [{ slug: item.slug, name: item.englishName }] : []));
      const creatureIds = new Set(defeated.flatMap((item) => (item.source?.startsWith('creature:') ? [item.source.slice('creature:'.length)] : [])));
      const creatures = new Map<string, Partial<MonsterData>>();
      if (creatureIds.size > 0) {
        const rows = (await fetchCampaignContent(props.campaignId, ['creature'])).filter((row) => creatureIds.has(row.id));
        for (const row of rows) {
          const opened = await openCampaignContent(row, campaignKeys, identity).catch(() => null);
          if (opened?.ok && opened.value.kind === 'creature') creatures.set(row.id, opened.value.payload.data as Partial<MonsterData>);
        }
      }
      return { defeated, facts: await loadOpponentFacts(defeated.flatMap((item) => (item.source ? [item.source] : [])), creatures, srdItems) };
    },
    [identity, props.campaignId, lootContext],
  );

  /** XP the end event carries for the end screen (plan G7) */
  const countXp = useCallback(
    async (state: EncounterState) => {
      if (!keys) return null;
      const { defeated, facts } = await defeatedFacts(state, keys);
      return rewardXp({ defeated: defeated.map((item) => ({ pid: item.pid, source: item.source })), plan: state.reward, facts: (source) => facts.get(source) ?? null });
    },
    [keys, defeatedFacts],
  );

  const prepareLoot = useCallback(
    async (state: EncounterState, result?: EncounterResult) => {
      if (!keys) return;
      const { defeated, facts } = await defeatedFacts(state, keys);
      const reward = computeReward({
        defeated: defeated.map((item) => ({ pid: item.pid, source: item.source })),
        plan: state.reward,
        facts: (source) => facts.get(source) ?? null,
        stages: lootContext?.stages ?? [],
        isArmor: (ref) => lootContext?.byRef.get(ref)?.armor ?? false,
        pool: lootContext?.items ?? [],
        random: () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32,
        ...(lootContext?.wearAuto
          ? {
              wear: {
                attacks: state.attacks,
                durability: (ref: string) => lootContext.byRef.get(ref)?.durability ?? null,
                weaponName: (ref: string) => (lootContext.byRef.get(ref)?.weapon ? (lootContext.byRef.get(ref)?.label ?? null) : null),
              },
            }
          : {}),
      });
      const characters = [...new Set(state.combatants.flatMap((item) => (item.kind === 'pc' && item.characterId ? [item.characterId] : [])))];
      // A defeat hands over the XP of the defeated opponents only; penalties are a separate distribution
      const lost = result === 'defeat';
      storeLootPrefill(props.campaignId, {
        v: 1,
        title: state.title,
        characters,
        xp: reward.xp,
        gear: [],
        ...(!lost && reward.items.length > 0 ? { items: reward.items } : {}),
        ...(!lost && Object.keys(reward.coins).length > 0 ? { coins: reward.coins } : {}),
        ...(!lost && reward.trinket ? { trinkets: [reward.trinket] } : {}),
        ...(result ? { result } : {}),
      });
      window.location.assign(`${props.campaignBase}/players/distribute?loot=1`);
    },
    [keys, props.campaignId, props.campaignBase, lootContext, defeatedFacts],
  );

  // `?start=<id>` (from the planning module) opens the start form of a prepared encounter once
  const [linked, setLinked] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('start')));
  useEffect(() => {
    if (!linked || !prepared) return;
    if (prepared.some((item) => item.id === linked)) {
      setStarting(linked);
      requestAnimationFrame(() => document.getElementById(`prepared-${linked}`)?.scrollIntoView({ block: 'center' }));
    }
    setLinked(null);
  }, [linked, prepared]);

  // `?fight=<source>:<ref>` (world persons, merchants): joins the running encounter or opens a quick one.
  // The person's name comes through the tab's handoff, never the URL (WP-03).
  const [fight, setFight] = useState(() => {
    if (typeof window === 'undefined') return null;
    const fighter = parseFightParam(new URLSearchParams(window.location.search).get('fight'));
    return fighter ? { ...fighter, label: takeHandoff(fightLabelTarget(fightParam(fighter)), PARTICIPANT_LABEL_MAX) ?? '' } : null;
  });
  useEffect(() => {
    if (!fight || !sources || !keys || !running.loaded) return;
    setFight(null);
    window.history.replaceState(null, '', window.location.pathname);
    const option = [...sources.srd, ...sources.creatures, ...sources.npcs].find((item) => item.source === fight.source && item.ref === fight.ref);
    if (!option) {
      showToast(t.fightMissing, 'warning');
      return;
    }
    if (running.loaded.encounter) void addToRunning(option, fight.label || undefined, true);
    else {
      setEditing({ quick: true, extra: { key: participantKey(), source: fight.source, ref: fight.ref, count: 1, side: 'enemies', ...(fight.label ? { label: fight.label } : {}) } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a fight link opens once, when its sources are ready
  }, [fight, sources, keys, running.loaded]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const loadedKeys = await ensureCampaignKeys(props.campaignId, identity);
      const [list, loadedSources] = await Promise.all([
        loadPreparedEncounters(props.campaignId, loadedKeys, identity),
        loadEncounterSources(props.campaignId, loadedKeys, identity, props.records, props.lang),
      ]);
      if (!active) return;
      setKeys(loadedKeys);
      setPrepared(list);
      setSources(loadedSources);
      setFailed(false);
    })().catch((err) => {
      console.error('[encounters] Loading failed:', err);
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [props.campaignId, props.records, props.lang, identity, run]);

  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(props.campaignId, PREPARED_TABLES, reload, { throttleMs: 1000, enabled: editing === null });

  const options = useMemo<Record<ParticipantSource, SourceOption[]>>(
    () => ({
      srd: sources?.srd ?? [],
      creature: sources?.creatures ?? [],
      npc: sources?.npcs ?? [],
      pc: sources?.characters ?? [],
      party: parties.parties.map((party) => ({ source: 'party' as const, ref: party.id, name: parties.nameOf(party.name) })),
    }),
    [sources, parties],
  );
  const names = useMemo(() => new Map(Object.values(options).flat().map((option) => [sourceKey(option.source, option.ref), option.name])), [options]);
  const nameOf = useCallback(
    (participant: Pick<PreparedParticipant, 'source' | 'ref' | 'label'>) => participant.label ?? names.get(sourceKey(participant.source, participant.ref)) ?? t.unknownParticipant,
    [names, t.unknownParticipant],
  );
  const characterNames = useMemo(() => new Map((sources?.characters ?? []).map((option) => [option.ref, option.name])), [sources]);
  const partyMembers = useCallback(
    (partyId: string) =>
      parties.memberships.filter((member) => member.partyId === partyId && member.status === 'active').flatMap((member) => {
        const name = characterNames.get(member.characterId);
        return name ? [name] : [];
      }),
    [parties.memberships, characterNames],
  );
  const campaignBase = props.campaignBase;
  const details = useCallback(
    (option: Pick<SourceOption, 'source' | 'ref' | 'name'>) => (
      <ParticipantDetails
        option={option}
        full={options[option.source].find((candidate) => candidate.ref === option.ref)}
        partyMembers={option.source === 'party' ? partyMembers(option.ref) : []}
        campaignBase={campaignBase}
        dictionary={dictionary}
        locale={props.lang}
      />
    ),
    [options, partyMembers, campaignBase, dictionary, props.lang],
  );
  /** The characters on our side, parties as their members */
  const characterIdsOf = useCallback(
    (participants: readonly PreparedParticipant[]) => {
      const ids = new Set<string>();
      for (const item of participants) {
        if (campOf(item.side) !== 'friend') continue;
        if (item.source === 'pc') ids.add(item.ref);
        if (item.source === 'party') for (const member of parties.memberships) if (member.partyId === item.ref && member.status === 'active') ids.add(member.characterId);
      }
      return [...ids];
    },
    [parties.memberships],
  );
  const levelsOf = useCallback(
    (participants: readonly PreparedParticipant[]) =>
      characterIdsOf(participants).flatMap((id) => {
        const level = sheets.get(id)?.sheet.level;
        return level ? [level] : [];
      }),
    [characterIdsOf, sheets],
  );
  const worldCreate = useMemo(() => (keys ? { campaignId: props.campaignId, keys, identity, onCreated: reloadGraph } : undefined), [keys, props.campaignId, identity, reloadGraph]);

  /** NPC values are read fresh from their sheets on every start, so wounds carry over */
  const npcStatsFor = async (participants: readonly PreparedParticipant[]): Promise<Map<string, CombatStats>> => {
    if (!keys || !participants.some((item) => item.source === 'npc')) return new Map();
    return loadNpcCombatStats({ campaignId: props.campaignId, keys, identity, sources: props.sources, locale: props.lang, unarmedName: dictionary.characters.play.unarmedStrike }).catch((err: unknown) => {
      console.error('[encounters] Loading NPC values failed:', err);
      return new Map<string, CombatStats>();
    });
  };

  /** The creature type of an SRD monster or campaign creature */
  const creatureType = useCallback(
    async (source: 'srd' | 'creature', ref: string): Promise<string | null> =>
      source === 'srd' ? ((await loadStatBlock(ref))?.data.creatureType ?? null) : (sources?.creatures.find((option) => option.ref === ref)?.statBlock?.data.creatureType ?? null),
    [sources],
  );

  /** Pictures of monsters and NPCs for the join events (G1); a failure starts the fight without them */
  const imagesFor = useCallback(
    async (participants: readonly PreparedParticipant[]): Promise<Map<string, CombatantImage>> => {
      if (!keys) return new Map();
      return loadCombatantImages(participants, {
        srdImage: (slug) => loadStatBlock(slug).then((block) => block?.image ?? null),
        npcPortraits: () => loadNpcPortraits(props.campaignId, keys, identity),
        creatureType,
      }).catch((err: unknown) => {
        console.error('[encounters] Loading pictures failed:', err);
        return new Map<string, CombatantImage>();
      });
    },
    [keys, props.campaignId, identity, creatureType],
  );
  const creatures = useMemo(() => new Map<string, Partial<MonsterData>>(options.creature.flatMap((option) => (option.statBlock ? [[option.ref, option.statBlock.data] as const] : []))), [options.creature]);
  const preparedFacts = usePreparedFacts({ prepared: props.view === 'list' && sources && keys ? prepared : null, creatures, levelsOf, imagesFor });

  const launchContext = (surprised: Surprise, npcStats: ReadonlyMap<string, CombatStats>, images: ReadonlyMap<string, CombatantImage>) => ({
    npcStats,
    images,
    names,
    creatureStats: new Map((sources?.creatures ?? []).flatMap((option): [string, CombatStats][] => (option.stats ? [[option.ref, option.stats]] : []))),
    partyMembers: new Map(
      parties.parties.map((party) => [party.id, parties.memberships.filter((member) => member.partyId === party.id && member.status === 'active').map((member) => member.characterId)]),
    ),
    characters: new Set(props.records.map((record) => record.id)),
    surprised: new Set<EncounterSide>(surprised === 'none' ? [] : [surprised]),
    unknownName: t.unknownParticipant,
    characterInitMods: initiativeMods,
    locale: props.lang,
  });

  const eventProblemText = (err: EventCheckError) =>
    err.problem === 'too-many' ? formatMessage(t.eventProblems.tooMany, { max: COMBATANTS_MAX }) : err.problem === 'too-large' ? t.eventProblems.tooLarge : t.eventProblems.invalid;

  /** The difficulty band of an encounter for the lobby header (G7); null when it can't be told */
  const difficultyFor = async (payload: EncounterPayload): Promise<Difficulty | null> => {
    const levels = levelsOf(payload.participants);
    if (levels.length === 0) return null;
    const srdItems = (lootContext?.items ?? []).flatMap((item) => (item.slug ? [{ slug: item.slug, name: item.englishName }] : []));
    const facts = await loadOpponentFacts([...new Set(opponentGroups(payload.participants).flatMap((item) => factsKey(item) ?? []))], creatures, srdItems);
    return difficultyOf(payload.xp ?? opponentsXp(payload.participants, facts), partyBudget(levels));
  };

  /** Starts a running encounter from a prepared or quick one */
  const start = async (payload: EncounterPayload, surprised: Surprise, preparedId: string | null = null) => {
    if (!keys) return;
    setBusy(true);
    try {
      const [npcStats, images, difficulty] = await Promise.all([
        npcStatsFor(payload.participants),
        imagesFor(payload.participants),
        difficultyFor(payload).catch((err: unknown) => {
          console.error('[encounters] Working out the difficulty failed:', err);
          return null;
        }),
      ]);
      const built = await buildLaunch(payload.participants, launchContext(surprised, npcStats, images));
      // Hidden opponents join without name and picture (G7); with the kind shown players see their creature type
      const kinds = payload.hideOpponents && payload.hideKind ? await loadCreatureTypes(payload.participants, creatureType) : null;
      const launch = payload.hideOpponents && !payload.pursuit ? { ...built, ...concealOpponents(built.combatants, built.stats, kinds ? (source) => kinds.get(source) ?? null : undefined) } : built;
      // All events are ready and checked before the encounter exists, so a failure leaves no empty one behind
      const events: OutgoingEvent[] = [{ scope: 'all', event: { t: 'start', title: payload.name } }];
      for (const combatants of joinChunks(launch.combatants)) events.push({ scope: 'all', event: { t: 'join', combatants } });
      for (const entries of statsChunks(launch.stats)) events.push({ scope: 'gm', event: { t: 'stats', entries } });
      if (payload.dmNotes) events.push({ scope: 'gm', event: { t: 'notes', text: payload.dmNotes } });
      // The lobby: description, place and presentation for every member; a place hidden from players stays out
      const locationId = payload.location ? parseWorldRef(payload.location) : null;
      const node = locationId ? graph?.byId.get(locationId) : undefined;
      const place = node && node.visibility === 'party' ? clip(node.payload.title, PLACE_MAX) : undefined;
      if (payload.description || place || difficulty)
        events.push({ scope: 'all', event: { t: 'brief', ...(payload.description ? { description: payload.description } : {}), ...(place ? { place } : {}), ...(difficulty ? { difficulty } : {}) } });
      if (payload.slides?.length) events.push({ scope: 'all', event: { t: 'story', slides: payload.slides } });
      // Planned loot and XP stay with the DM until the fight is won
      events.push({ scope: 'gm', event: { t: 'reward', ...rewardPlan(payload, launch.groups, lootDefault) } });
      for (const rolls of initChunks(launch.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
      // A prepared pursuit starts right away (phase E6)
      if (payload.pursuit) events.push({ scope: 'all', event: { t: 'chase', ...payload.pursuit } });
      await launchEncounter(props.campaignId, keys, events);
      queueToast(t.started);
      setStarting(null);
      // The list sorts and filters by when a prepared encounter was last played
      const stored = preparedId ? prepared?.find((item) => item.id === preparedId) : undefined;
      if (stored) {
        await savePreparedEncounter(props.campaignId, { ...stored.payload, playedAt: new Date().toISOString() }, stored, keys, identity).catch((err: unknown) =>
          console.error('[encounters] Marking the encounter as played failed:', err),
        );
      }
      window.location.assign(fightHref(props.campaignBase));
    } catch (err) {
      console.error('[encounters] Starting failed:', err);
      showToast(err instanceof EventCheckError ? eventProblemText(err) : t.startFailed, 'danger');
      running.reload();
    } finally {
      setBusy(false);
    }
  };

  /** Adds participants to the running encounter (monsters roll at once) */
  const addToRunning = async (option: SourceOption, label?: string, fromLink = false) => {
    const encounter = running.loaded?.encounter;
    if (!keys || !encounter || !running.loaded) return;
    const state = deriveState(running.loaded.events, running.loaded.authority);
    const present = new Set(state.combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])));
    const participant: PreparedParticipant = { key: participantKey(), source: option.source, ref: option.ref, count: 1, side: option.source === 'pc' || option.source === 'party' ? 'players' : 'enemies', ...(label ? { label } : {}) };
    try {
      const [npcStats, images] = await Promise.all([npcStatsFor([participant]), imagesFor([participant])]);
      const launch = await buildLaunch([participant], launchContext('none', npcStats, images), present);
      if (launch.combatants.length === 0) {
        showToast(t.alreadyIn);
        return;
      }
      // Monsters of the same kind are numbered on
      const same = state.combatants.filter((item) => item.name === launch.combatants[0].name || item.name.startsWith(`${launch.combatants[0].name} `)).length;
      if (launch.combatants.length === 1 && launch.combatants[0].kind !== 'pc' && same > 0) launch.combatants[0].name = `${launch.combatants[0].name} ${same + 1}`;
      const events: OutgoingEvent[] = joinChunks(launch.combatants).map((combatants) => ({ scope: 'all', event: { t: 'join', combatants } }));
      for (const entries of statsChunks(launch.stats)) events.push({ scope: 'gm', event: { t: 'stats', entries } });
      for (const rolls of initChunks(launch.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
      await appendEvents(props.campaignId, encounter.id, keys, events, state.combatants.length);
      showToast(formatMessage(t.joined, { name: label || option.name }));
      running.reload();
      if (props.view === 'list' && fromLink) window.location.assign(fightHref(props.campaignBase));
    } catch (err) {
      console.error('[encounters] Adding failed:', err);
      showToast(err instanceof EventCheckError ? eventProblemText(err) : t.run.sendFailed, 'danger');
    }
  };

  const save = async (payload: EncounterPayload) => {
    if (!keys || !editing || 'quick' in editing) return;
    setBusy(true);
    try {
      const stored = editing.id ? prepared?.find((item) => item.id === editing.id) : undefined;
      await savePreparedEncounter(props.campaignId, payload, stored ?? null, keys, identity);
      // Images of removed slides leave the storage once the encounter no longer needs them
      const kept = new Set((payload.slides ?? []).map((slide) => slide.image.path));
      for (const slide of stored?.payload.slides ?? []) if (!kept.has(slide.image.path)) void deleteWikiImage(slide.image.path);
      showToast(t.saved);
      setEditing(null);
      reload();
    } catch (err) {
      console.error('[encounters] Saving failed:', err);
      showToast(t.saveFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      const slides = prepared?.find((item) => item.id === id)?.payload.slides ?? [];
      await deletePreparedEncounter(props.campaignId, id);
      for (const slide of slides) void deleteWikiImage(slide.image.path);
      showToast(t.deleted);
      reload();
    } catch (err) {
      console.error('[encounters] Deleting failed:', err);
      showToast(t.deleteFailed, 'danger');
    }
  };

  // The end screen of the encounter that ended last (G7)
  const finished = running.loaded?.encounter ? null : (running.loaded?.ended ?? null);
  const endMarks = useEndMarks(finished?.id ?? null);
  // On the fight page a fight paused since then comes first
  const outpaced = props.view === 'fight' && !!finished && (running.loaded?.paused ?? []).some((item) => Date.parse(item.pausedAt) > Date.parse(finished.endedAt));
  const past = useFightHistory(props.campaignId, props.view === 'list' || finished ? keys : null, identity, false);
  const endedState = useMemo(() => (finished && running.loaded ? deriveState(running.loaded.events, running.loaded.authority) : null), [finished, running.loaded]);
  const { state: finishedState, note, changed } = useMemo(() => withReport(endedState, past.history, notes, finished?.id), [endedState, past.history, notes, finished?.id]);
  useSpentNotes(props.campaignId, notes, running.loaded, past.history, props.history !== 0);
  useReportWriter(props.campaignId, keys, identity, finished?.id ?? null, props.history !== 0);
  const [distributing, setDistributing] = useState(false);
  const distribute = (state: EncounterState) => {
    if (finished) endMarks.add('distributed');
    setDistributing(true);
    prepareLoot(state, state.result ?? undefined)
      .catch((err: unknown) => {
        console.error('[encounters] Opening the distribution failed:', err);
        showToast(t.run.sendFailed, 'danger');
      })
      .finally(() => setDistributing(false));
  };

  // The links stay mounted while a fight is paused, resumed or ends
  const renderView = () => {
    if (failed || running.failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
    if (!prepared || !sources || !keys || !running.loaded) return <Icon name="loader" className="animate-spin text-accent" />;

    const live = running.loaded.encounter ? { ...running.loaded, encounter: running.loaded.encounter } : null;
    const summary = finished && finishedState && !endMarks.closed && !outpaced && (
      <EncounterSummary
        dictionary={dictionary}
        lang={props.lang}
        state={finishedState}
        endedAt={finished.endedAt}
        portraits={portraits}
        onClose={() => endMarks.add('closed')}
        onDistribute={() => distribute(finishedState)}
        distributed={endMarks.distributed}
        busy={distributing}
        note={note}
        changed={changed}
      />
    );
    const pausedFights = (
      <PausedFights
        dictionary={dictionary}
        lang={props.lang}
        campaignId={props.campaignId}
        keys={keys}
        identity={identity}
        notes={notes}
        onNoted={reloadNotes}
        isDm
        fights={paused}
        running={live !== null}
        portraits={portraits}
        onResumed={() => (props.view === 'fight' ? running.reload() : window.location.assign(fightHref(props.campaignBase)))}
        onChanged={running.reload}
      />
    );
    if (props.view === 'fight' && !live)
      return (
        <div className="space-y-6">
          {pausedFights}
          {summary}
          {running.loaded.paused.length === 0 && <NoFight t={t} href={listHref(props.campaignBase)} />}
        </div>
      );
    const banner = live && props.view === 'list' ? <RunningFight dictionary={dictionary} campaignId={props.campaignId} userId={props.userId} encounterId={live.encounter.id} state={withTitle(deriveState(live.events, live.authority), notes?.get(live.encounter.id)?.note)} authority={live.authority} portraits={portraits} href={fightHref(props.campaignBase)} onChanged={running.reload} /> : null;
    if (live && props.view === 'fight') {
      const state = deriveState(live.events, live.authority);
      // Characters and NPCs are single persons: once in the encounter, they can't be added again
      const taken = new Set(
        state.combatants.flatMap((item) => (item.characterId ? [sourceKey('pc', item.characterId)] : item.npcId ? [sourceKey('npc', item.npcId)] : [])),
      );
      return (
        <>
        <EncounterRun
        lang={props.lang}
          dictionary={dictionary}
          campaignId={props.campaignId}
          userId={props.userId}
          isDm
          keys={keys}
          initiativeMods={initiativeMods}
          pcAttacks={combat.attacks}
          pcArmor={combat.armor}
        pcSpeed={combat.speed}
        pcSheets={sheets}
        reactionSeconds={props.reactionSeconds}
        hiddenRolls={hiddenRolls}
        onHiddenRolls={(on) => void changeHiddenRolls(on)}
          pcSaves={combat.saves}
          pcSpells={combat.spells}
          pcFeatures={combat.features}
          pcChase={combat.chase}
          ownPlay={ownPlay}
          blockedPlay={blockedPlay}
          portraits={portraits}
          pictureFor={pictureFor}
          loaded={live}
          title={notes?.get(live.encounter.id)?.note.title}
          onChanged={running.reload}
          onLoot={(state, result) => {
            addEndMark(live.encounter.id, 'distributed');
            return prepareLoot(withTitle(state, notes?.get(live.encounter.id)?.note), result);
          }}
          countXp={countXp}
          addPanel={<ParticipantPicker t={t} ui={dictionary.ui} editionLabel={dictionary.srdEntry.edition51} options={options} taken={taken} onAdd={(option) => void addToRunning(option)} />}
        />
        </>
      );
    }

    if (editing) {
      const quick = 'quick' in editing;
      const initial: EncounterPayload | null = quick
        ? {
            v: 1,
            name: editing.pursuit ? t.quickPursuit : t.quickName,
            ...(editing.pursuit ? { pursuit: DEFAULT_PURSUIT } : {}),
            // Quick encounter: every player character of the campaign against what the DM picks
            participants: [
              ...(sources.characters ?? []).map((option) => ({ key: participantKey(), source: 'pc' as const, ref: option.ref, count: 1, side: 'players' as const })),
              ...(editing.extra ? [editing.extra] : []),
            ],
          }
        : editing.id
          ? (prepared.find((item) => item.id === editing.id)?.payload ?? null)
          : null;
      return (
        <div className="space-y-6">
        {banner}
        <EncounterWizard
          key={quick ? (editing.pursuit ? 'quick-pursuit' : 'quick') : (editing.id ?? 'new')}
          dictionary={dictionary}
          campaignId={props.campaignId}
          mode={quick ? 'quick' : 'prepared'}
          initial={initial}
          editing={!quick && editing.id !== null}
          options={options}
          nameOf={nameOf}
          partyMembers={partyMembers}
          world={{ graph, create: worldCreate }}
          details={details}
          loot={lootContext}
          defaultLootMode={lootDefault}
          xpUsed={props.xpUsed}
          levelsOf={levelsOf}
          busy={busy}
          cancelHref={window.location.pathname}
          onSubmit={(payload, surprised) => void (quick ? start(payload, surprised) : save(payload))}
        />
        </div>
      );
    }

    return (
      <div className="space-y-8">
      {banner}
      {pausedFights}
      {summary}
      <EncounterList
        dictionary={dictionary}
        lang={props.lang}
        prepared={prepared}
        graph={graph}
        nameOf={nameOf}
        partyMembers={partyMembers}
        charactersOf={(participants) => characterIdsOf(participants).map((id) => ({ id, name: characterNames.get(id) ?? t.unknownParticipant }))}
        facts={preparedFacts}
        portraits={portraits}
        starting={starting}
        busy={busy}
        fightRunning={live !== null}
        onQuick={() => setEditing({ quick: true })}
        onQuickPursuit={() => setEditing({ quick: true, pursuit: true })}
        onNew={() => setEditing({ id: null })}
        onEdit={(id) => setEditing({ id })}
        onDelete={remove}
        onRemoveAi={async (id) => {
          const stored = prepared?.find((item) => item.id === id);
          if (!stored || !keys) return;
          await savePreparedEncounter(props.campaignId, { ...stored.payload, ai: false }, stored, keys, identity);
          reload();
        }}
        onStartOpen={(id) => setStarting(starting === id ? null : id)}
        onStart={(item, surprised) => void start(item.payload, surprised, item.id)}
      />
      <RecentFights dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} keys={keys} identity={identity} sources={props.sources} portraits={portraits} isDm={props.isDm} history={past.history} onChanged={past.reload} historyHref={historyHref(props.campaignBase)} />
      </div>
    );
  };
  return (
    <>
      <OwnCharacterLinks props={props} identity={identity} dictionary={dictionary} sheets={sheets} loaded={running.loaded} paused={paused} onPlay={reportPlay} />
      {renderView()}
    </>
  );
}

function PlayerEncounters({ identity, dictionary, ...props }: EncountersAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const t = dictionary.encounters;
  const running = useRunningEncounter(props.campaignId, identity);
  const [hiddenRolls] = useHiddenRolls(props.campaignId, props.hiddenRolls, t.settings.failed);
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  useEffect(() => {
    void ensureCampaignKeys(props.campaignId, identity)
      .then(setKeys)
      .catch((err) => console.error('[encounters] Opening the keys failed:', err));
  }, [props.campaignId, identity]);
  const sheets = useCharacterSheets(props, identity, keys);
  const initiativeMods = useMemo(() => new Map([...sheets].map(([id, derived]) => [id, derived.sheet.initiative])), [sheets]);
  const [ownPlay, reportPlay, blockedPlay] = useOwnPlay();
  const combat = useSheetCombat(sheets, dictionary, props.lang, ownPlay);
  const portraits = useCharacterPortraits(props.records, keys);
  const paused = usePausedFights(props.campaignId, identity, running.loaded);
  const { notes, reload: reloadNotes } = useEncounterNotes(props.campaignId, keys, identity);
  // The end screen of the encounter that ended last (G7)
  const finished = running.loaded?.encounter ? null : (running.loaded?.ended ?? null);
  const endMarks = useEndMarks(finished?.id ?? null);
  // On the fight page a fight paused since then comes first
  const outpaced = props.view === 'fight' && !!finished && (running.loaded?.paused ?? []).some((item) => Date.parse(item.pausedAt) > Date.parse(finished.endedAt));
  // Opponents still hidden when the fight ended stay unknown to players
  const past = useFightHistory(props.campaignId, props.view === 'list' || finished ? keys : null, identity, false);
  const endedState = useMemo(
    () => (finished && running.loaded ? playerView(deriveState(running.loaded.events, running.loaded.authority), (type) => (type ? dictionary.encounters.run.unknownKinds[type] : dictionary.encounters.run.unknownCreature)) : null),
    [finished, running.loaded, dictionary],
  );
  const { state: finishedState, note, changed } = useMemo(() => withReport(endedState, past.history, notes, finished?.id), [endedState, past.history, notes, finished?.id]);

  // Players have nothing else on the list page: a running fight takes them to its page (S1)
  const toFight = props.view === 'list' && !!running.loaded?.encounter;
  useEffect(() => {
    if (toFight) window.location.replace(fightHref(props.campaignBase));
  }, [toFight, props.campaignBase]);

  // The links stay mounted while a fight is paused, resumed or ends
  const renderView = () => {
    if (running.failed) return <Alert tone="danger">{t.loadFailed}</Alert>;
    if (!running.loaded || !keys || toFight) return <Icon name="loader" className="animate-spin text-accent" />;
    if (!running.loaded.encounter)
      return (
        <div className="space-y-4">
          <PausedFights
            dictionary={dictionary}
            lang={props.lang}
            campaignId={props.campaignId}
            keys={keys}
            identity={identity}
            notes={notes}
            onNoted={reloadNotes}
            isDm={false}
            fights={paused}
            running={false}
            portraits={portraits}
            notice={props.view === 'fight'}
            onResumed={running.reload}
            onChanged={running.reload}
          />
          {finished && finishedState && !endMarks.closed && !outpaced && (
            <EncounterSummary dictionary={dictionary} lang={props.lang} state={finishedState} endedAt={finished.endedAt} portraits={portraits} onClose={() => endMarks.add('closed')} note={note} changed={changed} />
          )}
          {running.loaded.paused.length > 0 ? null : props.view === 'fight' ? <NoFight t={t} href={null} /> : <p className="text-sm text-fg-muted">{t.playerWaiting}</p>}
          {props.view === 'list' && <RecentFights dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} keys={keys} identity={identity} sources={props.sources} portraits={portraits} isDm={props.isDm} history={past.history} onChanged={past.reload} historyHref={historyHref(props.campaignBase)} />}
        </div>
      );
    return (
      <>
      <EncounterRun
        lang={props.lang}
        dictionary={dictionary}
        campaignId={props.campaignId}
        userId={props.userId}
        isDm={false}
        keys={keys}
        initiativeMods={initiativeMods}
        pcAttacks={combat.attacks}
        pcArmor={combat.armor}
        pcSpeed={combat.speed}
        pcSheets={sheets}
        reactionSeconds={props.reactionSeconds}
        hiddenRolls={hiddenRolls}
        pcSaves={combat.saves}
        pcSpells={combat.spells}
        pcFeatures={combat.features}
        pcChase={combat.chase}
        ownPlay={ownPlay}
        blockedPlay={blockedPlay}
        portraits={portraits}
        loaded={{ ...running.loaded, encounter: running.loaded.encounter }}
        title={notes?.get(running.loaded.encounter.id)?.note.title}
        onChanged={running.reload}
      />
      </>
    );
  };
  return (
    <>
      <OwnCharacterLinks props={props} identity={identity} dictionary={dictionary} sheets={sheets} loaded={running.loaded} paused={paused} onPlay={reportPlay} />
      {renderView()}
    </>
  );
}

/** Ended fights for every member; DM browsers fill in missing reports (S1b) */
function HistoryEncounters({ identity, dictionary, ...props }: EncountersAppProps & { identity: Identity; dictionary: TranslationDictionary }) {
  const [keys, setKeys] = useState<CampaignKeys | null>(null);
  const [keysFailed, setKeysFailed] = useState(false);
  useEffect(() => {
    void ensureCampaignKeys(props.campaignId, identity)
      .then(setKeys)
      .catch((err) => {
        console.error('[encounters] Opening the keys failed:', err);
        setKeysFailed(true);
      });
  }, [props.campaignId, identity]);
  const portraits = useCharacterPortraits(props.records, keys);
  const { history, failed, reload } = useFightHistory(props.campaignId, keys, identity, props.isDm && props.history !== 0);
  return <FightHistory dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} keys={keys} identity={identity} sources={props.sources} isDm={props.isDm} onChanged={reload} history={history} failed={failed || keysFailed} portraits={portraits} listHref={listHref(props.campaignBase)} />;
}

export default function EncountersApp(props: EncountersAppProps) {
  const dictionary = getTranslations(props.lang);
  return (
    <IdentityGate userId={props.userId} labels={dictionary.identity}>
      {(identity) => (
        <SheetLinkProvider records={props.records} userId={props.userId} campaignPublicId={props.campaignPublicId} dictionary={dictionary}>
          {props.view === 'history' ? (
            <HistoryEncounters {...props} identity={identity} dictionary={dictionary} />
          ) : props.isDm ? (
            <DmEncounters {...props} identity={identity} dictionary={dictionary} />
          ) : (
            <PlayerEncounters {...props} identity={identity} dictionary={dictionary} />
          )}
        </SheetLinkProvider>
      )}
    </IdentityGate>
  );
}
