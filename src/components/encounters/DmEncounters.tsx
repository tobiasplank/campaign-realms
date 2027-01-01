/**
 * Encounters pages of DM roles (phase P5; split from EncountersApp.tsx, fix
 * plan documentation/20261223_audit_2a_fixplan.md, S9): the list of prepared
 * encounters with the wizard, and the running fight. Starting stands in
 * useEncounterStart.ts, loot in useFightLoot.ts, the choices of participants
 * in useParticipants.tsx.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { whenIdle } from '../../lib/ui/whenIdle';
import { later, reportFailure } from '../base/Later';
import Button from '../base/Button';
import Icon from '../base/Icon';
import ModuleNew from '../base/ModuleNew';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import { ensureCampaignKeys, type CampaignKeys } from '../../lib/campaign/keys';
import { findMonster, nameStatBlocks, preloadStatBlocks, StatBlocksError } from '../../lib/companions/creatures';
import type { CombatantImage, EncounterResult } from '../../lib/encounters/events';
import { loadNpcPortraits, srdCombatantImage } from '../../lib/encounters/images';
import { withTitle } from '../../lib/encounters/note';
import { encounterErrorText, encounterErrorTone, readsWhole } from '../../lib/encounters/client';
import { stateOf } from '../../lib/encounters/openedFights';
import { ownImages, PARTICIPANT_LABEL_MAX, participantKey, type EncounterPayload, type PreparedParticipant } from '../../lib/encounters/prepared';
import { DEFAULT_PURSUIT } from '../../lib/encounters/pursuit';
import { deletePreparedEncounter, loadEncounterSources, loadPreparedEncounters, savePreparedEncounter, sourceKey, withStored, type EncounterSources, type OpenEncounter } from '../../lib/encounters/sources';
import type { Combatant, EncounterState } from '../../lib/encounters/state';
import { pauseEncounter } from '../../lib/encounters/sending';
import { useRunningFight } from '../../lib/encounters/useRunningFight';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { fightLabelTarget, takeHandoff } from '../../lib/ui/handoff';
import { CodeFileError } from '../../lib/ui/codeFile';
import { showLastingToast, showToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';
import { deleteWikiImage } from '../../lib/wiki/images';
import { fightParam, parseFightParam } from '../../lib/world/secret';
import type { LootFight } from '../../lib/items/lootPrefill';
import { usePartyData } from '../campaign/workspace/usePartyData';
import { useWorldGraph } from '../world/useWorldGraph';
import { aboveList, ENCOUNTER_PARAM, fightHref, historyHref, type OpenEncountersProps } from './encounterPages';
import { EncounterList, EncounterRun, EncounterSummary, PausedFights, RecentFights } from './laterViews';
import { addEndMark, readMarks } from './endMarks';
import LoadFailed from './LoadFailed';
import NoFight from './NoFight';
import OwnCharacterLinks, { useOwnPlay } from './OwnCharacterLinks';
import RunningFight from './RunningFight';
import { useCharacterPortraits } from './useCharacterPortraits';
import { useCharacterSheets } from './useCharacterSheets';
import { useEncounterNotes, useSpentNotes } from './useEncounterNotes';
import { useEncounterStart } from './useEncounterStart';
import { useEndedFight } from './useEndedFight';
import { useFightLoot } from './useFightLoot';
import { pastTitle, useFightManager } from './useFightManager';
import { useReportWriter } from './useFightReports';
import { useFightSettings } from './useFightSettings';
import { useLootContext } from './useLootContext';
import { useParticipants } from './useParticipants';
import { usePastLoot } from './usePastLoot';
import { usePausedFights } from './usePausedFights';
import { usePreparedFacts } from './usePreparedFacts';
import { useSheetCombat } from './useSheetCombat';
import '../../styles/fight.css';

// Loaded when they are shown (fix plan S8)
const EncounterWizard = later(() => import('./EncounterWizard'), { spinner: true });
const StartDialog = later(() => import('./StartDialog'));
const AddToFight = later(() => import('./AddToFight'), { spinner: true });
/** Nothing waits for it: what happened meanwhile is booked once it is there. Without it the NPCs keep their old hit points, so a failure is told */
const NpcBooking = later(() => import('./NpcBooking'), { start: 'idle', failed: () => reportFailure(new Error('NpcBooking'), false) });
// The seams with the maps (plan 20261227_plan_map_figures.md, 4.1); both ask by themselves whether there is something to do
const PutOnMap = later(() => import('../maps/figures/PutOnMap'), { start: 'idle' });
const TakeFoesOff = later(() => import('../maps/figures/TakeFoesOff'), { start: 'idle' });

const PREPARED_TABLES = ['campaign_content'] as const;

/** What the DM page shows besides the list: the wizard for a new, an existing or a quick encounter (`?encounter=`) */
type Editing = { id: string | null } | { quick: true; extra?: PreparedParticipant; pursuit?: true } | null;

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

export default function DmEncounters(allProps: OpenEncountersProps) {
  const { identity, dictionary, ...props } = allProps;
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
  useState(() => nameStatBlocks(props.statBlocksFile));
  const portraits = useCharacterPortraits(props.records, keys);
  /** The picture of a monster or NPC again, after a DM role hid it (G1) */
  const pictureFor = useCallback(
    async (item: Combatant): Promise<CombatantImage | null> => {
      if (item.npcId && keys) {
        const portrait = (await loadNpcPortraits(props.campaignId, keys, identity)).get(item.npcId);
        return portrait ? { portrait } : null;
      }
      if (item.source?.startsWith('srd:')) return srdCombatantImage((await findMonster(item.source.slice(4)))?.image);
      return null;
    },
    [keys, props.campaignId, identity],
  );
  const { graph, reload: reloadGraph } = useWorldGraph(props.campaignId, keys, identity, props.lang);
  const running = useRunningFight(props.campaignId, identity);
  const paused = usePausedFights(props.campaignId, identity, running.loaded);
  const { notes, reload: reloadNotes } = useEncounterNotes(props.campaignId, keys, identity);
  // Items and stages for the loot step and for the loot of a won fight
  const loot = useLootContext(props.campaignId, keys, editing !== null || Boolean(running.loaded?.encounter), identity, props.sources, dictionary, props.lang);
  const [ownPlay, reportPlay, blockedPlay] = useOwnPlay();
  // The list needs only levels; the start form and the wizard come before a start
  const { sheets, load: loadSheets, watch } = useCharacterSheets({ ...props, ownPlay }, identity, keys, props.view === 'fight' || editing !== null || starting !== null);
  const initiativeMods = useMemo(() => new Map([...sheets].map(([id, derived]) => [id, derived.sheet.initiative])), [sheets]);
  const combat = useSheetCombat(sheets, dictionary, props.lang);
  const { hiddenRolls, reactionSeconds, pursuitRules, changeHiddenRolls } = useFightSettings(props.campaignId, props, t.settings.failed);
  const { countXp, prepareLoot } = useFightLoot(allProps, keys, loot.load);
  const participants = useParticipants(allProps, sources, parties, sheets);
  const { options, nameOf, partyMembers, faceOf, details, speedOf, levelsOf, seatsOf } = participants;
  const { start, addToRunning, adding, imagesFor, creatures } = useEncounterStart(allProps, { keys, prepared, sources, parties, running, graph, sheets, loadSheets, participants, setBusy, onStarted: () => setStarting(null) });

  // `?start=<id>` (from the planning module) opens the start dialog of a prepared encounter once
  const [linked, setLinked] = useState(() => (typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('start')));
  /** The list, which loads on its own, brings it into view */
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const scrolled = useCallback(() => setScrollTo(null), []);
  useEffect(() => {
    if (!linked || !prepared) return;
    if (prepared.some((item) => item.id === linked)) {
      setStarting(linked);
      setScrollTo(linked);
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
    if (!fight || !sources || !keys || !running.loaded || running.failed) return;
    setFight(null);
    window.history.replaceState(null, '', window.location.pathname);
    const option = [...sources.srd, ...sources.creatures, ...sources.npcs].find((item) => item.source === fight.source && item.ref === fight.ref);
    if (!option) {
      showToast(t.fightMissing, 'warning');
      return;
    }
    if (running.loaded.encounter) void addToRunning(option, { label: fight.label || undefined, fromLink: true });
    else {
      setEditing({ quick: true, extra: { key: participantKey(), source: fight.source, ref: fight.ref, count: 1, side: 'enemies', ...(fight.label ? { label: fight.label } : {}) } });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a fight link opens once, when its sources are ready
  }, [fight, sources, keys, running.loaded, running.failed]);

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

  const worldCreate = useMemo(() => (keys ? { campaignId: props.campaignId, keys, identity, onCreated: reloadGraph } : undefined), [keys, props.campaignId, identity, reloadGraph]);
  const preparedFacts = usePreparedFacts({ prepared: props.view === 'list' && sources && keys ? prepared : null, creatures, levelsOf, imagesFor });

  /** The last save of the encounter being edited failed: its assistant says so and offers another try */
  const [unsaved, setUnsaved] = useState(false);
  useEffect(() => setUnsaved(false), [editing]);
  const save = async (payload: EncounterPayload) => {
    if (!keys || !editing || 'quick' in editing) return;
    setBusy(true);
    setUnsaved(false);
    try {
      const stored = editing.id ? prepared?.find((item) => item.id === editing.id) : undefined;
      const saved = await savePreparedEncounter(props.campaignId, payload, stored ?? null, keys, identity);
      // At once, not with the reload: whoever starts it right away gets what was just saved
      setPrepared((list) => withStored(list ?? [], saved));
      // Images the encounter no longer needs leave the storage
      const kept = new Set(ownImages(payload));
      for (const path of stored ? ownImages(stored.payload) : []) if (!kept.has(path)) void deleteWikiImage(path);
      showToast(t.saved);
      setEditing(null);
      reload();
    } catch (err) {
      console.error('[encounters] Saving failed:', err);
      setUnsaved(true);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    try {
      const stored = prepared?.find((item) => item.id === id);
      await deletePreparedEncounter(props.campaignId, id);
      for (const path of stored ? ownImages(stored.payload) : []) void deleteWikiImage(path);
      showToast(t.deleted);
      reload();
    } catch (err) {
      console.error('[encounters] Deleting failed:', err);
      showToast(t.deleteFailed, 'danger');
    }
  };

  // The end screen of the encounter that ended last (G7)
  const { finished, endMarks, past, shown } = useEndedFight(allProps, true, keys, running.loaded, notes);
  useSpentNotes(props.campaignId, notes, running.loaded, past.history, props.history !== 0);
  useEffect(() => whenIdle(preloadStatBlocks), []);
  // The end screen comes the moment a fight ends
  useEffect(() => whenIdle(EncounterSummary.preload), []);
  useReportWriter(props.campaignId, keys, identity, finished?.id ?? null, props.history !== 0 && !!running.loaded && readsWhole(running.loaded), t.history.blocked);
  const { handOverFirst, dialogs: handOverDialog } = useFightManager({ dictionary, lang: props.lang, campaignId: props.campaignId, campaignBase: props.campaignBase, keys, identity, sources: props.sources, portraits, isDm: true, onChanged: past.reload });
  const { skip, working } = usePastLoot({ dictionary, lang: props.lang, campaignId: props.campaignId, campaignBase: props.campaignBase, keys, identity, sources: props.sources, onChanged: running.reload });
  /** Values of earlier fights nobody took over go to the sheets first, so nobody starts with the old ones */
  const startFight = async (...args: Parameters<typeof start>) => {
    if (!keys) return;
    setBusy(true);
    try {
      const { handOverOpenValues } = await import('../../lib/encounters/openValues');
      const ask = await handOverOpenValues({ campaignId: props.campaignId, keys, identity, sources: props.sources });
      if (ask && !readMarks(ask.fight.id).has('asked')) {
        const go = await handOverFirst(ask.fight, pastTitle(dictionary, past.history?.reports.get(ask.fight.id)));
        if (!go) return;
        addEndMark(ask.fight.id, 'asked');
      }
    } catch (err) {
      // Never what keeps a fight from starting: the values stay in the history
      console.error('[encounters] Handing over open values failed:', err);
    } finally {
      setBusy(false);
    }
    await start(...args);
  };
  /** The running fight makes room for the one about to start */
  const pauseRunning = async (encounterId: string) => {
    setBusy(true);
    try {
      await pauseEncounter(props.campaignId, encounterId);
      showToast(t.pause.done);
    } catch (err) {
      console.error('[encounters] Pausing failed:', err);
      showToast(encounterErrorText(err, t.pause.failed), encounterErrorTone(err));
    } finally {
      setBusy(false);
      running.reload();
    }
  };
  const [distributing, setDistributing] = useState(false);
  /** On the way to the distribution; the end screen offers it again when it could not be prepared */
  const openLoot = async (state: EncounterState, fight: LootFight, result?: EncounterResult): Promise<boolean> => {
    try {
      await prepareLoot(state, fight, result);
      return true;
    } catch (err) {
      console.error('[encounters] Opening the distribution failed:', err);
      if (err instanceof CodeFileError) showLastingToast(t.loot.itemsFailed, { label: dictionary.ui.reload, run: reloadPage }, 'danger');
      else showToast(err instanceof StatBlocksError ? dictionary.srdEntry.errors.statBlocksFailed : t.loot.prepareFailed, 'danger');
      return false;
    }
  };
  const handedOut = running.loaded?.loot ?? null;
  const distribute = async (state: EncounterState, encounterId: string) => {
    setDistributing(true);
    await openLoot(state, { id: encounterId, known: handedOut?.distributionId ?? null }, state.result ?? undefined);
    setDistributing(false);
  };

  const known = prepared !== null && sources !== null && keys !== null && running.loaded !== null;
  const stale = failed || running.failed;
  const retryLoad = () => {
    if (failed) reload();
    if (running.failed) running.reload();
  };

  // Only the page with the list opens the wizard
  const above = aboveList({ view: props.view, running: !!running.loaded?.encounter, wizard: known && props.view === 'list' && editing !== null, stale: known && stale });

  // The links stay mounted while a fight is paused, resumed or ends
  const renderView = () => {
    // What is known stays: a wizard with typed text or a running fight never makes way for a message
    if (!known && stale) return <LoadFailed dictionary={dictionary} known={false} denied={running.denied} retry={retryLoad} />;
    if (!prepared || !sources || !keys || !running.loaded) return <Icon name="loader" className="animate-spin text-accent" />;

    const live = running.loaded.encounter ? { ...running.loaded, encounter: running.loaded.encounter } : null;
    const summary = shown && finished && (
      <EncounterSummary
        dictionary={dictionary}
        lang={props.lang}
        state={shown.state}
        endedAt={shown.endedAt}
        portraits={portraits}
        onClose={() => endMarks.add('closed')}
        onDistribute={() => void distribute(shown.state, finished.id)}
        distributedAt={handedOut?.at ?? null}
        onSkip={() => void skip(finished.id)}
        skippedAt={running.loaded.lootSkipped}
        busy={distributing || working !== null}
        xpUsed={props.xpUsed}
        extra={props.maps && <TakeFoesOff lang={props.lang} campaignId={props.campaignId} identity={identity} encounter={finished.id} state={shown.state} />}
        note={shown.note}
        changed={shown.changed}
        you={shown.you}
      />
    );
    const pausedFights = !!paused?.length && (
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
        portraits={portraits}
        running={live !== null}
        onResumed={() => (props.view === 'fight' ? running.reload() : window.location.assign(fightHref(props.campaignBase)))}
        onChanged={running.reload}
      />
    );
    if (props.view === 'fight' && !live)
      return (
        <div className="space-y-6">
          {summary}
          {pausedFights}
          {running.loaded.paused.length === 0 && <NoFight dictionary={dictionary} isDm campaignBase={props.campaignBase} below={!!summary} />}
        </div>
      );
    const banner = live && above.card ? <RunningFight dictionary={dictionary} campaignId={props.campaignId} userId={props.userId} encounterId={live.encounter.id} state={withTitle(stateOf(live), notes?.get(live.encounter.id)?.note)} authority={live.authority} href={fightHref(props.campaignBase)} portraits={portraits} onChanged={running.reload} /> : null;
    if (live && props.view === 'fight') {
      const state = stateOf(live);
      // Characters and NPCs are single persons: once in the encounter, they can't be added again
      const taken = new Set(
        [...state.combatants, ...state.reserve.map(({ item }) => item)].flatMap((item) => (item.characterId ? [sourceKey('pc', item.characterId)] : item.npcId ? [sourceKey('npc', item.npcId)] : [])),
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
        reactionSeconds={reactionSeconds}
        hiddenRolls={hiddenRolls}
        onHiddenRolls={(on) => void changeHiddenRolls(on)}
          pcSaves={combat.saves}
          pcFeatures={combat.features}
          pcChase={combat.chase}
          pursuitRules={pursuitRules}
          ownPlay={ownPlay}
          blockedPlay={blockedPlay}
          portraits={portraits}
          pictureFor={pictureFor}
          loaded={live}
          title={notes?.get(live.encounter.id)?.note.title}
          stale={running.failed}
          onChanged={running.reload}
          // It ended just now: nobody has handed anything out yet
          onLoot={(state, result) => openLoot(withTitle(state, notes?.get(live.encounter.id)?.note), { id: live.encounter.id, known: null }, result)}
          countXp={countXp}
          mapButton={props.maps && <PutOnMap lang={props.lang} campaignId={props.campaignId} publicId={props.campaignPublicId} userId={props.userId} identity={identity} />}
          addPanel={<AddToFight lang={props.lang} round={state.track || state.pursuit ? null : state.round} dictionary={dictionary} imagesFor={imagesFor} portraits={portraits} faceOf={faceOf} options={options} taken={taken} locked={running.failed || adding} onAdd={(option, arrival) => void addToRunning(option, { arrival })} />}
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
        <EncounterWizard
          lang={props.lang}
          pursuitRules={pursuitRules}
          key={quick ? (editing.pursuit ? 'quick-pursuit' : 'quick') : (editing.id ?? 'new')}
          dictionary={dictionary}
          campaignId={props.campaignId}
          keys={keys}
          identity={identity}
          parties={parties}
          mode={quick ? 'quick' : 'prepared'}
          initial={initial}
          editing={!quick && editing.id !== null}
          options={options}
          nameOf={nameOf}
          partyMembers={partyMembers}
          world={{ graph, create: worldCreate }}
          details={details}
          speedOf={speedOf}
          loot={loot}
          defaultLootMode={props.lootMode}
          xpUsed={props.xpUsed}
          levelsOf={levelsOf}
          seatsOf={seatsOf}
          imagesFor={imagesFor}
          portraits={portraits}
          faceOf={faceOf}
          busy={busy}
          failed={unsaved}
          note={above.noteInWizard && <LoadFailed dictionary={dictionary} known retry={retryLoad} />}
          cancelHref={window.location.pathname}
          onSubmit={(payload, surprised) => void (quick ? startFight(payload, surprised) : save(payload))}
        />
      );
    }

    const toStart = prepared.find((item) => item.id === starting);
    const plan = (
      <Button variant="primary" className="w-full" onClick={() => setEditing({ id: null })}>
        {t.newEncounter}
      </Button>
    );
    // After a fight its end stands where the title does, and the ways below it
    const ways = (
      <div className={`realm-encounters__ways ${summary ? '' : 'realm-on-picture'}`} data-below={summary ? true : undefined}>
        <Button icon="footprints" disabled={live !== null} onClick={() => setEditing({ quick: true, pursuit: true })}>
          {t.quickPursuit}
        </Button>
        <Button icon="swords" disabled={live !== null} onClick={() => setEditing({ quick: true })}>
          {t.quickEncounter}
        </Button>
        {summary ? (
          <Button icon="plus" onClick={() => setEditing({ id: null })}>
            {t.newEncounter}
          </Button>
        ) : (
          <div className="max-lg:hidden">{plan}</div>
        )}
      </div>
    );
    return (
      <div className="realm-encounters">
      {!summary && ways}
      {!summary && <ModuleNew>{plan}</ModuleNew>}
      {summary}
      {summary && ways}
      {(banner || pausedFights) && (
        <div className="realm-encounters__now">
          {banner}
          {pausedFights}
        </div>
      )}
      <div className="realm-encounters__lists">
      <EncounterList
        dictionary={dictionary}
        lang={props.lang}
        prepared={prepared}
        graph={graph}
        nameOf={nameOf}
        partyMembers={partyMembers}
        facts={preparedFacts}
        starting={starting}
        scrollTo={scrollTo}
        onScrolled={scrolled}
        onEdit={(id) => setEditing({ id })}
        onDelete={remove}
        onRemoveAi={async (id) => {
          const stored = prepared?.find((item) => item.id === id);
          if (!stored || !keys) return;
          const saved = await savePreparedEncounter(props.campaignId, { ...stored.payload, ai: false }, stored, keys, identity);
          setPrepared((list) => withStored(list ?? [], saved));
          reload();
        }}
        onStartOpen={setStarting}
      />
      <RecentFights dictionary={dictionary} lang={props.lang} campaignId={props.campaignId} campaignBase={props.campaignBase} keys={keys} identity={identity} sources={props.sources} portraits={portraits} isDm={props.isDm} history={past.history} onChanged={past.reload} historyHref={historyHref(props.campaignBase)} />
      </div>
      {toStart && (
        <StartDialog
          key={toStart.id}
          dictionary={dictionary}
          lang={props.lang}
          payload={toStart.payload}
          seats={seatsOf(toStart.payload.participants)}
          imagesFor={imagesFor}
          portraits={portraits}
          busy={busy}
          running={live && { title: withTitle(stateOf(live), notes?.get(live.encounter.id)?.note).title || t.run.untitled, href: fightHref(props.campaignBase), onPause: () => void pauseRunning(live.encounter.id) }}
          onClose={() => setStarting(null)}
          onStart={(surprised) => void startFight(toStart.payload, surprised, toStart.id)}
        />
      )}
      </div>
    );
  };
  return (
    <>
      {watch}
      <NpcBooking campaignId={props.campaignId} identity={identity} keys={keys} loaded={running.loaded} sources={props.sources} />
      <OwnCharacterLinks props={allProps} sheets={sheets} loaded={running.loaded} paused={paused} onPlay={reportPlay} />
      {above.note && <LoadFailed dictionary={dictionary} known locked={running.failed && !!running.loaded?.encounter} retry={retryLoad} />}
      {renderView()}
      {handOverDialog}
    </>
  );
}
