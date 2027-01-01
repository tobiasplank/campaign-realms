/**
 * Starting an encounter and adding participants to the running one, for DM
 * roles (phase P5d; split from EncountersApp.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): reads values and pictures
 * fresh, builds the events and sends them only when all of them are ready and
 * checked.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { findMonster, StatBlocksError } from '../../lib/companions/creatures';
import { encounterErrorText, encounterErrorTone } from '../../lib/encounters/client';
import { appendEvents, EventCheckError, IncompleteStartError, launchEncounter } from '../../lib/encounters/sending';
import { difficultyOf, partyBudget, type Difficulty } from '../../lib/encounters/difficulty';
import { COMBATANTS_MAX, type CombatantImage } from '../../lib/encounters/events';
import { loadCombatantImages, loadCreatureTypes, loadNpcPortraits } from '../../lib/encounters/images';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { isSecretlyLate, withArrival, type Arrival } from '../../lib/encounters/latecomers';
import { fightSnapshot, isFightStale, reloadedFight } from '../../lib/encounters/liveFight';
import { stateOf } from '../../lib/encounters/openedFights';
import { loadOpponentFacts, NO_GEAR } from '../../lib/encounters/opponents';
import { participantKey, type EncounterPayload, type PreparedParticipant } from '../../lib/encounters/prepared';
import { factsKey, opponentGroups, opponentsXp } from '../../lib/encounters/reward';
import { markPlayed, type CombatStats, type EncounterSources, type OpenEncounter, type SourceOption } from '../../lib/encounters/sources';
import type { useRunningFight } from '../../lib/encounters/useRunningFight';
import type { MonsterData } from '../../lib/srd/schema';
import { codeFile, CodeFileError } from '../../lib/ui/codeFile';
import { formatMessage } from '../../lib/ui/format';
import { queueToast, showLastingToast, showToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';
import { whenIdle } from '../../lib/ui/whenIdle';
import type { usePartyData } from '../campaign/workspace/usePartyData';
import type { useWorldGraph } from '../world/useWorldGraph';
import { fightHref, type OpenEncountersProps } from './encounterPages';
import type { NpcFightStats } from './npcGear';
import type { useCharacterSheets } from './useCharacterSheets';
import type { useParticipants } from './useParticipants';

interface StartContext {
  keys: CampaignKeys | null;
  prepared: OpenEncounter[] | null;
  sources: EncounterSources | null;
  parties: ReturnType<typeof usePartyData>;
  running: ReturnType<typeof useRunningFight>;
  graph: ReturnType<typeof useWorldGraph>['graph'];
  sheets: ReadonlyMap<string, DerivedSheet>;
  loadSheets: ReturnType<typeof useCharacterSheets>['load'];
  participants: Pick<ReturnType<typeof useParticipants>, 'options' | 'names' | 'levelsOf'>;
  /** A start is on its way */
  setBusy: (busy: boolean) => void;
  /** The fight has begun: the start form closes */
  onStarted: () => void;
}

/** Only a start needs these, so the page opens without them */
const launching = () => codeFile(() => import('../../lib/encounters/launch'));
const npcCode = () => codeFile(() => import('./npcGear'));
const arranging = () => codeFile(() => import('../../lib/encounters/launchEvents'));

export function useEncounterStart(props: OpenEncountersProps, { keys, prepared, sources, parties, running, graph, sheets, loadSheets, participants: { options, names, levelsOf }, setBusy, onStarted }: StartContext) {
  const { identity, dictionary } = props;
  const t = dictionary.encounters;
  /** Someone is being added; the ref also stops a second click before the next render */
  const sending = useRef(false);
  const [adding, setAdding] = useState(false);
  // There before the click, also in a page that stays open over a release; a failure is told on the click
  useEffect(() => whenIdle(() => void Promise.all([launching(), arranging()]).catch(() => undefined)), []);

  /** NPC values are read fresh from their sheets on every start, so wounds carry over */
  const npcStatsFor = async (participants: readonly PreparedParticipant[]): Promise<NpcFightStats> => {
    if (!keys || !participants.some((item) => item.source === 'npc')) return { stats: new Map() };
    const { loadFightStats } = await npcCode();
    return loadFightStats(dictionary, names, { campaignId: props.campaignId, keys, identity, sources: props.sources, locale: props.lang, npcIds: participants.flatMap((item) => (item.source === 'npc' ? [item.ref] : [])), unarmedName: dictionary.characters.play.unarmedStrike }).catch((err: unknown) => {
      console.error('[encounters] Loading NPC values failed:', err);
      return { stats: new Map() };
    });
  };

  /** NPCs get the gear of their stat block when the fight begins; a failure leaves that to their page */
  const fillGearOf = async (participants: readonly PreparedParticipant[]): Promise<void> => {
    const ids = participants.flatMap((item) => (item.source === 'npc' ? [item.ref] : []));
    if (!keys || ids.length === 0) return;
    await npcCode()
      .then(({ fillFightGear }) => fillFightGear(props.campaignId, keys, identity, props.sources, dictionary, ids))
      .catch((err: unknown) => console.error('[encounters] Filling the inventories failed:', err instanceof Error ? err.name : 'unknown'));
  };

  /** The creature type of an SRD monster or campaign creature */
  const creatureType = useCallback(
    async (source: 'srd' | 'creature', ref: string): Promise<string | null> =>
      source === 'srd' ? ((await findMonster(ref))?.creatureType ?? null) : (sources?.creatures.find((option) => option.ref === ref)?.statBlock?.data.creatureType ?? null),
    [sources],
  );

  /** Pictures of monsters and NPCs for the join events (G1); a failure starts the fight without them */
  const imagesFor = useCallback(
    async (participants: readonly PreparedParticipant[]): Promise<Map<string, CombatantImage>> => {
      if (!keys) return new Map();
      return loadCombatantImages(participants, {
        srdImage: (slug) => findMonster(slug).then((monster) => monster?.image ?? null),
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

  /** The sheets with what everyone carries, for initiative; a failure starts the fight without them, but never one of our own files: loading the page brings it back */
  const completeSheets = () =>
    loadSheets().catch((err: unknown) => {
      if (err instanceof CodeFileError) throw err;
      console.error('[encounters] Reading the sheets failed:', err);
      return sheets;
    });

  const launchContext = (surprised: ReadonlySet<string>, npcStats: ReadonlyMap<string, CombatStats>, images: ReadonlyMap<string, CombatantImage>, complete: ReadonlyMap<string, DerivedSheet>) => ({
    npcStats,
    images,
    names,
    creatureStats: new Map((sources?.creatures ?? []).flatMap((option): [string, CombatStats][] => (option.stats ? [[option.ref, option.stats]] : []))),
    partyMembers: new Map(
      parties.parties.map((party) => [party.id, parties.memberships.filter((member) => member.partyId === party.id && member.status === 'active').map((member) => member.characterId)]),
    ),
    characters: new Set(props.records.map((record) => record.id)),
    surprised,
    unknownName: t.unknownParticipant,
    characterInitMods: new Map([...complete].map(([id, derived]) => [id, derived.sheet.initiative])),
    locale: props.lang,
  });

  const eventProblemText = (err: EventCheckError) =>
    err.problem === 'too-many' ? formatMessage(t.eventProblems.tooMany, { max: COMBATANTS_MAX }) : err.problem === 'too-large' ? t.eventProblems.tooLarge : t.eventProblems.invalid;

  /** Why the start failed: our own check, or what the server said (full storage, another fight runs) */
  const startProblemText = (err: unknown): string =>
    err instanceof EventCheckError ? eventProblemText(err) : err instanceof IncompleteStartError ? formatMessage(t.startIncomplete, { reason: encounterErrorText(err.reason, t.startInterrupted) }) : err instanceof StatBlocksError ? dictionary.srdEntry.errors.statBlocksFailed : encounterErrorText(err, t.startFailed);

  /** Too many participants or too much text is for the DM to change, not to report */
  const startProblemTone = (err: unknown) =>
    err instanceof EventCheckError && err.problem !== 'invalid' ? 'warning' : encounterErrorTone(err instanceof IncompleteStartError ? err.reason : err);

  /** Trying again can't bring back a file of the page, only loading the page can */
  const showProblem = (err: unknown, text: (err: unknown) => string) => {
    if (err instanceof CodeFileError) showLastingToast(dictionary.ui.partFailed, { label: dictionary.ui.reload, run: reloadPage }, 'danger');
    else showToast(text(err), startProblemTone(err));
  };

  /** The difficulty band of an encounter for the lobby header (G7); null when it can't be told */
  const difficultyFor = async (payload: EncounterPayload): Promise<Difficulty | null> => {
    // A harder fight than everyone sees would tell of the reinforcements they don't
    const known = payload.participants.filter((item) => !isSecretlyLate(item));
    const isAll = known.length === payload.participants.length;
    const levels = levelsOf(known);
    if (levels.length === 0) return null;
    const facts = await loadOpponentFacts(opponentGroups(known).flatMap((item) => factsKey(item) ?? []), creatures, NO_GEAR);
    return difficultyOf((isAll ? payload.xp : undefined) ?? opponentsXp(known, facts), partyBudget(levels));
  };

  /** Starts a running encounter from a prepared or quick one */
  const start = async (payload: EncounterPayload, surprised: ReadonlySet<string>, preparedId: string | null = null) => {
    if (!keys) return;
    setBusy(true);
    try {
      const [{ buildLaunch, rewardPlan }, { launchEvents }, npcs, images, complete, difficulty] = await Promise.all([
        launching(),
        arranging(),
        npcStatsFor(payload.participants),
        imagesFor(payload.participants),
        completeSheets(),
        difficultyFor(payload).catch((err: unknown) => {
          console.error('[encounters] Working out the difficulty failed:', err);
          return null;
        }),
        fillGearOf(payload.participants),
      ]);
      const built = await buildLaunch(payload.participants, launchContext(surprised, npcs.stats, images, complete));
      // Hidden opponents join without name and picture (G7); with the kind shown players see their creature type
      const kinds = payload.hideOpponents && payload.hideKind ? await loadCreatureTypes(payload.participants, creatureType) : null;
      // All events are ready and checked before the encounter exists, so a failure leaves no empty one behind
      const events = launchEvents({ payload, built, kinds, sideNames: t.sides, graph, difficulty, reward: rewardPlan(payload, built.groups, props.lootMode) });
      await launchEncounter(props.campaignId, keys, events);
      queueToast(t.started);
      if (npcs.unconfirmed) queueToast(npcs.unconfirmed, 'warning', 0);
      onStarted();
      // The list sorts and filters by when a prepared encounter was last played
      const stored = preparedId ? prepared?.find((item) => item.id === preparedId) : undefined;
      if (stored) {
        await markPlayed(props.campaignId, stored, new Date().toISOString(), keys, identity).catch((err: unknown) => {
          console.error('[encounters] Marking the encounter as played failed:', err);
          // The fight runs; its page says why the encounter still stands among the prepared ones
          queueToast(t.markPlayedFailed, 'warning');
        });
      }
      window.location.assign(fightHref(props.campaignBase));
    } catch (err) {
      console.error('[encounters] Starting failed:', err);
      showProblem(err, startProblemText);
      running.reload();
    } finally {
      setBusy(false);
    }
  };

  /** Adds participants to the running encounter (monsters roll at once), or for a later round */
  const addToRunning = async (option: SourceOption, { label, fromLink = false, arrival = null }: { label?: string; fromLink?: boolean; arrival?: Arrival | null }) => {
    const encounter = running.loaded?.encounter;
    if (!keys || !encounter || !running.loaded || sending.current) return;
    if (isFightStale(props.campaignId, props.userId)) {
      showToast(t.staleLocked, 'warning');
      return;
    }
    const present = new Set(stateOf(running.loaded).combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])));
    const participant = withArrival({ key: participantKey(), source: option.source, ref: option.ref, count: 1, side: option.source === 'pc' || option.source === 'party' ? 'players' : 'enemies', ...(label ? { label } : {}) }, arrival);
    sending.current = true;
    setAdding(true);
    try {
      const [{ buildLaunch }, { joiningEvents }, npcs, images, complete] = await Promise.all([launching(), arranging(), npcStatsFor([participant]), imagesFor([participant]), completeSheets(), fillGearOf([participant])]);
      const launch = await buildLaunch([participant], launchContext(new Set(), npcs.stats, images, complete), present);
      if (launch.combatants.length === 0) {
        showToast(t.alreadyIn);
        return;
      }
      // Another DM role may have added someone, or announced a reinforcement, since
      await reloadedFight(props.campaignId, props.userId);
      const newest = fightSnapshot(props.campaignId, props.userId).loaded;
      if (isFightStale(props.campaignId, props.userId) || newest?.encounter?.id !== encounter.id) {
        showToast(t.staleLocked, 'warning');
        return;
      }
      const state = stateOf(newest);
      const events = joiningEvents(launch, participant.side, state);
      await appendEvents(props.campaignId, encounter.id, keys, events, state);
      showToast(arrival ? formatMessage(t.run.arrivalAdded, { name: label || option.name, round: arrival.round }) : formatMessage(t.joined, { name: label || option.name }));
      if (npcs.unconfirmed) showToast(npcs.unconfirmed, 'warning', 0);
      if (props.view === 'list' && fromLink) window.location.assign(fightHref(props.campaignBase));
    } catch (err) {
      console.error('[encounters] Adding failed:', err);
      showProblem(err, () => (err instanceof EventCheckError ? eventProblemText(err) : err instanceof StatBlocksError ? dictionary.srdEntry.errors.statBlocksFailed : t.run.sendFailed));
    } finally {
      // The next one is checked against a fight that holds this one, also when only some of its events arrived
      await reloadedFight(props.campaignId, props.userId);
      sending.current = false;
      setAdding(false);
    }
  };

  return { start, addToRunning, adding, imagesFor, creatures };
}
