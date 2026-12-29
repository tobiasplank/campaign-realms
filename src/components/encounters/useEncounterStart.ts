/**
 * Starting an encounter and adding participants to the running one, for DM
 * roles (phase P5d; split from EncountersApp.tsx, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): reads values and pictures
 * fresh, builds the events and sends them only when all of them are ready and
 * checked.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { findMonster, StatBlocksError } from '../../lib/companions/creatures';
import { encounterErrorText, encounterErrorTone, type OutgoingEvent } from '../../lib/encounters/client';
import { appendEvents, EventCheckError, IncompleteStartError, launchEncounter } from '../../lib/encounters/sending';
import { concealOpponents } from '../../lib/encounters/conceal';
import { difficultyOf, partyBudget, type Difficulty } from '../../lib/encounters/difficulty';
import { COMBATANTS_MAX, initChunks, joinChunks, PLACE_MAX, statsChunks, type CombatantImage } from '../../lib/encounters/events';
import { loadCombatantImages, loadCreatureTypes, loadNpcPortraits } from '../../lib/encounters/images';
import type { DerivedSheet } from '../../lib/encounters/initiative';
import { isFightStale, reloadedFight } from '../../lib/encounters/liveFight';
import { stateOf } from '../../lib/encounters/openedFights';
import { loadOpponentFacts, NO_GEAR } from '../../lib/encounters/opponents';
import { placeSurroundings } from '../../lib/encounters/placeSurroundings';
import { campOf, participantKey, type EncounterPayload, type EncounterSide, type PreparedParticipant } from '../../lib/encounters/prepared';
import { factsKey, opponentGroups, opponentsXp } from '../../lib/encounters/reward';
import { savePreparedEncounter, type CombatStats, type EncounterSources, type OpenEncounter, type SourceOption } from '../../lib/encounters/sources';
import type { useRunningFight } from '../../lib/encounters/useRunningFight';
import type { MonsterData } from '../../lib/srd/schema';
import { codeFile, CodeFileError } from '../../lib/ui/codeFile';
import { formatMessage } from '../../lib/ui/format';
import { queueToast, showLastingToast, showToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';
import { clip } from '../../lib/validate';
import { parseWorldRef } from '../../lib/world';
import type { usePartyData } from '../campaign/workspace/usePartyData';
import type { useWorldGraph } from '../world/useWorldGraph';
import { fightHref, type OpenEncountersProps } from './encounterPages';
import type { Surprise } from './EncounterWizard';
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
const sorting = () => codeFile(() => import('../../lib/encounters/factionLaunch'));

export function useEncounterStart(props: OpenEncountersProps, { keys, prepared, sources, parties, running, graph, sheets, loadSheets, participants: { options, names, levelsOf }, setBusy, onStarted }: StartContext) {
  const { identity, dictionary } = props;
  const t = dictionary.encounters;
  /** Someone is being added; the ref also stops a second click before the next render */
  const sending = useRef(false);
  const [adding, setAdding] = useState(false);

  /** NPC values are read fresh from their sheets on every start, so wounds carry over */
  const npcStatsFor = async (participants: readonly PreparedParticipant[]): Promise<Map<string, CombatStats>> => {
    if (!keys || !participants.some((item) => item.source === 'npc')) return new Map();
    const { loadNpcCombatStats } = await npcCode();
    return loadNpcCombatStats({ campaignId: props.campaignId, keys, identity, sources: props.sources, locale: props.lang, npcIds: participants.flatMap((item) => (item.source === 'npc' ? [item.ref] : [])), unarmedName: dictionary.characters.play.unarmedStrike }).catch((err: unknown) => {
      console.error('[encounters] Loading NPC values failed:', err);
      return new Map<string, CombatStats>();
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

  /** The sheets with what everyone carries, for initiative; a failure starts the fight without them */
  const completeSheets = () =>
    loadSheets().catch((err: unknown) => {
      console.error('[encounters] Reading the sheets failed:', err);
      return sheets;
    });

  const launchContext = (surprised: Surprise, npcStats: ReadonlyMap<string, CombatStats>, images: ReadonlyMap<string, CombatantImage>, complete: ReadonlyMap<string, DerivedSheet>) => ({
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
    const levels = levelsOf(payload.participants);
    if (levels.length === 0) return null;
    const facts = await loadOpponentFacts(opponentGroups(payload.participants).flatMap((item) => factsKey(item) ?? []), creatures, NO_GEAR);
    return difficultyOf(payload.xp ?? opponentsXp(payload.participants, facts), partyBudget(levels));
  };

  /** Starts a running encounter from a prepared or quick one */
  const start = async (payload: EncounterPayload, surprised: Surprise, preparedId: string | null = null) => {
    if (!keys) return;
    setBusy(true);
    try {
      const [{ buildLaunch, rewardPlan }, { launchFactions, withoutSides }, npcStats, images, complete, difficulty] = await Promise.all([
        launching(),
        sorting(),
        npcStatsFor(payload.participants),
        imagesFor(payload.participants),
        completeSheets(),
        difficultyFor(payload).catch((err: unknown) => {
          console.error('[encounters] Working out the difficulty failed:', err);
          return null;
        }),
        fillGearOf(payload.participants),
      ]);
      const built = await buildLaunch(payload.participants, launchContext(surprised, npcStats, images, complete));
      // Hidden opponents join without name and picture (G7); with the kind shown players see their creature type
      const kinds = payload.hideOpponents && payload.hideKind ? await loadCreatureTypes(payload.participants, creatureType) : null;
      // Members of a hidden faction are hidden too, and join without their side (plan 20261221/05)
      const factions = launchFactions(payload.pursuit ? { participants: [] } : payload, built, t.sides);
      const hides = (item: { pid: string; side: EncounterSide }) => factions.secret.has(item.pid) || (payload.hideOpponents === true && !payload.pursuit && campOf(item.side) === 'foe');
      const concealed = concealOpponents(built.combatants, built.stats, kinds ? (source) => kinds.get(source) ?? null : undefined, hides);
      const launch = { ...built, combatants: withoutSides(concealed.combatants, factions.secret), stats: concealed.stats };
      // All events are ready and checked before the encounter exists, so a failure leaves no empty one behind
      const events: OutgoingEvent[] = [{ scope: 'all', event: { t: 'start', title: payload.name } }];
      for (const combatants of joinChunks(launch.combatants)) events.push({ scope: 'all', event: { t: 'join', combatants } });
      for (const entries of statsChunks(launch.stats)) events.push({ scope: 'gm', event: { t: 'stats', entries } });
      events.push(...factions.events);
      if (payload.dmNotes) events.push({ scope: 'gm', event: { t: 'notes', text: payload.dmNotes } });
      // The lobby: description, place and presentation for every member; a place hidden from players stays out
      const locationId = payload.location ? parseWorldRef(payload.location) : null;
      const node = locationId ? graph?.byId.get(locationId) : undefined;
      const place = node && node.visibility === 'party' ? clip(node.payload.title, PLACE_MAX) : undefined;
      if (payload.description || place || difficulty)
        events.push({ scope: 'all', event: { t: 'brief', ...(payload.description ? { description: payload.description } : {}), ...(place ? { place } : {}), ...(difficulty ? { difficulty } : {}) } });
      if (payload.slides?.length) events.push({ scope: 'all', event: { t: 'story', slides: payload.slides } });
      // Planned loot and XP stay with the DM until the fight is won
      events.push({ scope: 'gm', event: { t: 'reward', ...rewardPlan(payload, launch.groups, props.lootMode) } });
      for (const rolls of initChunks(launch.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
      // The kind of place stays with the DM roles: even that would say something about a hidden one
      const ground = placeSurroundings(graph, locationId);
      if (ground) events.push({ scope: 'gm', event: { t: 'ground', surroundings: ground } });
      // The lobby's pursuit set-up opens with what was prepared (plan 20261221/05, phase 4)
      if (payload.pursuit) {
        const { quarry, distance, surroundings } = payload.pursuit;
        events.push({ scope: 'gm', event: { t: 'planned', quarry, ...(distance !== undefined ? { distance } : {}), ...(surroundings ? { surroundings } : {}) } });
      }
      await launchEncounter(props.campaignId, keys, events);
      queueToast(t.started);
      onStarted();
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
      showProblem(err, startProblemText);
      running.reload();
    } finally {
      setBusy(false);
    }
  };

  /** Adds participants to the running encounter (monsters roll at once) */
  const addToRunning = async (option: SourceOption, label?: string, fromLink = false) => {
    const encounter = running.loaded?.encounter;
    if (!keys || !encounter || !running.loaded || sending.current) return;
    if (isFightStale(props.campaignId, props.userId)) {
      showToast(t.staleLocked, 'warning');
      return;
    }
    const state = stateOf(running.loaded);
    const present = new Set(state.combatants.flatMap((item) => (item.characterId ? [item.characterId] : [])));
    const participant: PreparedParticipant = { key: participantKey(), source: option.source, ref: option.ref, count: 1, side: option.source === 'pc' || option.source === 'party' ? 'players' : 'enemies', ...(label ? { label } : {}) };
    sending.current = true;
    setAdding(true);
    try {
      const [{ buildLaunch }, npcStats, images, complete] = await Promise.all([launching(), npcStatsFor([participant]), imagesFor([participant]), completeSheets(), fillGearOf([participant])]);
      const launch = await buildLaunch([participant], launchContext('none', npcStats, images, complete), present);
      if (launch.combatants.length === 0) {
        showToast(t.alreadyIn);
        return;
      }
      // Monsters of the same kind are numbered on
      const same = state.combatants.filter((item) => item.name === launch.combatants[0].name || item.name.startsWith(`${launch.combatants[0].name} `)).length;
      if (launch.combatants.length === 1 && launch.combatants[0].kind !== 'pc' && same > 0) launch.combatants[0].name = `${launch.combatants[0].name} ${same + 1}`;
      const events: OutgoingEvent[] = joinChunks(launch.combatants).map((combatants) => ({ scope: 'all', event: { t: 'join', combatants } }));
      for (const entries of statsChunks(launch.stats)) events.push({ scope: 'gm', event: { t: 'stats', entries } });
      // In a fight with factions they join the first one of their side that everyone knows
      const faction = state.factions.find((item) => !item.hidden && item.side === participant.side);
      if (faction) events.push({ scope: 'all', event: { t: 'belong', faction: faction.id, pids: launch.combatants.map((item) => item.pid) } });
      for (const rolls of initChunks(launch.initiatives)) events.push({ scope: 'all', event: { t: 'inits', rolls } });
      await appendEvents(props.campaignId, encounter.id, keys, events, state.combatants.length);
      showToast(formatMessage(t.joined, { name: label || option.name }));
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
