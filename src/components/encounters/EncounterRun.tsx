/**
 * A running encounter (phase P5d), for DM roles and players. The state is
 * derived from the events (src/lib/encounters/state.ts); every action
 * appends an event. DM roles run turns, roll the missing initiatives, set
 * values, reorder, describe monster health, reveal values and add or remove
 * participants. Players roll the initiative of their own characters and end
 * their own turn. Players never see monster values unless revealed.
 *
 * This file is the page (fix plan documentation/20261223_audit_2a_fixplan.md,
 * S9): what it shows and in which order. The state and sending stand in
 * useFight.ts, what members do in fightActions.ts, what DM browsers do by
 * themselves in useFightAutomation.ts, reaction prompts in useFightPrompts.ts.
 */
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/vocabulary';
import { trayRollEvent } from '../../lib/encounters/actions';
import type { EncounterResult } from '../../lib/encounters/events';
import { factionMarkText, factionNews, revealFaction } from '../../lib/encounters/factionState';
import { logCount } from '../../lib/encounters/fightLog';
import { everFought } from '../../lib/encounters/reader';
import { decidedResult } from '../../lib/encounters/state';
import { attacksPerAction } from '../../lib/play/attacks';
import { formatMessage } from '../../lib/ui/format';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';
import { OCCUPIED } from '../../lib/ui/occupied';
import { showToast } from '../../lib/ui/toast';
import { whenIdle } from '../../lib/ui/whenIdle';
import RollLogButton from '../play/RollLogButton';
import ActionResult from './ActionResult';
import CombatantRow from './CombatantRow';
import type { NotedAction } from './actionPanel';
import { AttackPanel } from './EncounterAttacks';
import type * as Pursuit from './EncounterPursuit';
import EncounterStage from './EncounterStage';
import { fightActions, type Fight } from './fightActions';
import FightCombatants from './FightCombatants';
import FightHeader from './FightHeader';
import InitiativeTrack from './InitiativeTrack';
import OwedSaves from './OwedSaves';
import { OwnCards, TurnStats } from './OwnFighters';
import ReactionPrompt from './ReactionPrompt';
import { TurnNoteReminder } from './TurnNote';
import { useUpNext } from './UpNext';
import { useInitiativeCall } from './useInitiativeCall';
import { combatantOf, useFightState, type EncounterRunProps } from './useFight';
import { usePursuitEnd } from './usePursuitEnd';
import { useFightAutomation } from './useFightAutomation';
import { useFightPrompts } from './useFightPrompts';
import '../../styles/play.css';
import '../../styles/factions.css';
import '../../styles/fight.css';
import styles from '../../styles/fight-field.late.css?url';

export { styles };

// Pursuits are rare: their views load when they are shown (fix plan S8). The panel serves fights that began on the older lead track
const PursuitPanel = later<ComponentProps<typeof Pursuit.PursuitPanel>>(() => import('./EncounterPursuit').then((part) => ({ default: part.PursuitPanel })), { spinner: true });
const PursuitView = later(() => import('./PursuitView'), { spinner: true });
// Only before the first turn
const EncounterLobby = later(() => import('./EncounterLobby'), { spinner: true });
const PursuitSetup = later(() => import('./PursuitSetup'));
const SlipDialog = later(() => import('./SlipDialog'));
const GrabSaves = later(() => import('./GrabSaves'));
const InitiativeDialog = later(() => import('./InitiativeDialog'));
// Stands beside the turn; empty until somebody has acted
const FightLog = later(() => import('./FightLog'), { spinner: true });
// Only for members with a character in the fight, on its turn
const TurnSheetParts = later(() => import('./TurnSheetParts'), { spinner: true });
// Asked for once in a fight; closes when it can't load, so the next click asks for it again
const PauseDialog = later(() => import('./PauseDialog'));
const ConcentrationBack = later(() => import('./ConcentrationBack'), { start: 'idle' });
// Shows only after a roll of this member's that a trait lets them roll again
const RerollOffers = later(() => import('./RerollOffers'));
const SincePause = later(() => import('./SincePause'));
const FightDecided = later(() => import('./FightDecided'));
// So are fights with factions
const FactionLegend = later(() => import('./FactionLegend'));
const FactionsDialog = later(() => import('./FactionsDialog'));

export default function EncounterRun(props: EncounterRunProps) {
  // Asked for whoever fights ([SEC-1])
  useSrdPictures('monster');
  // How it ends shows at once then, and that a fight page asks says nothing about it
  useSrdPictures('end');
  // The first action never waits for the log
  useEffect(() => whenIdle(FightLog.preload), []);
  const { dictionary, lang, userId, isDm, pcAttacks, pcSpeed, pcSheets, hiddenRolls, pcFeatures, pcChase, ownPlay, blockedPlay, portraits, loaded, addPanel, onLoot } = props;
  const base = useFightState(props);
  // The turn never waits for the character's own actions
  const ownSheets = pcSheets.size > 0;
  useEffect(() => {
    if (ownSheets) TurnSheetParts.preload();
  }, [ownSheets]);
  const actions = fightActions(base);
  const fight: Fight = { ...base, ...actions, endPursuit: usePursuitEnd(base, actions.end) };
  // A pursuit can begin at any moment, for everyone at once: its view and styles are there by then
  useEffect(() => whenIdle(PursuitView.preload), []);
  const { t, full, state, next, busy, mine, current, send, lobby, chasing, tracking, ownInFight, you, say, myTurn, unveil, advance, rollMissing, rollOwnMissing, sendWish, setLobby, sheetMod, pcSpells, mods, setMods, resolve, end, pause, rollDamage } = fight;
  const initiative = useInitiativeCall(fight);
  const { preset, panelKey, prompts, offersOf, choose, dismiss } = useFightPrompts(fight);
  useFightAutomation(fight);
  const sides = dictionary.encounters.sides;
  /** Attacks per Attack action of the characters whose sheets the reader holds (Extra Attack, G4) */
  const attackCounts = useMemo(() => new Map([...pcSheets].map(([id, derived]) => [id, attacksPerAction(derived.sheet)])), [pcSheets]);
  /** Players: the action kept for the own turn, only in this window (plan 20261229_plan_fight_field.md) */
  const [noted, setNoted] = useState<NotedAction | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [manual, setManual] = useState(10);
  /** DM roles: initiative values, order, removal, revealed values and other corrections */
  const [corrections, setCorrections] = useState(false);
  /** The decided result the DM chose to fight on past */
  const [dismissed, setDismissed] = useState<EncounterResult | null>(null);
  /** DM roles: the set-up of a pursuit is open */
  const [pursuing, setPursuing] = useState(false);
  /** Combatant whose full controls are open in the drawer (S1) */
  const [detail, setDetail] = useState<string | null>(null);
  /** DM roles: combatants chosen for damage or healing at once (S1 quick input) */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  /** DM roles: the relations of the factions are open */
  const [relating, setRelating] = useState(false);
  /** DM roles: the pause dialog is open */
  const [pausing, setPausing] = useState(false);

  /** A player who joined later knows only a part of the fight, so nothing here offers a turn */
  const partly = !isDm && !fight.whole;
  const decided = isDm && fight.whole ? decidedResult(state) : null;
  const showDecided = decided !== null && decided !== dismissed && !state.pursuit;
  /** Corrections show when DM roles open them (in the lobby too: ties, values, the order list) */
  const correcting = isDm && corrections;
  /** The running fight is a stage: combatants and the log beside the turn (S1); the lobby and pursuits keep one column */
  const stage = !lobby && !chasing;
  // The log beside the turn (and under a pursuit); "Mine" are DM-run creatures for DM roles
  const fightLog = (
    <FightLog dictionary={dictionary} lang={lang} state={state} isDm={isDm} busy={busy !== null} portraits={portraits} you={you} mine={(item) => (isDm ? !item.characterId : mine(item))} onResolve={(record, outcome) => void resolve(record, outcome)} />
  );
  // "You're next" from the full order: an opponent hidden from players still takes its turn (S7); kept here, because the head moves between lobby and stage
  const upNextText = useUpNext(full, (item) => !isDm && mine(item), dictionary, say);
  /** Phones: "End turn" waits at the bottom of the screen instead of the header (G8) */
  const turnBar = fight.mayEnd;
  /** What the acting combatant did this turn, for everyone to follow */
  const turnLines = current ? state.attacks.filter((record) => record.pid === current.pid && record.seq > state.turnSeq) : [];
  /** What changed about the factions, until the next turn begins */
  const news =
    state.ended || chasing
      ? []
      : factionNews(state).flatMap((mark) => {
          const text = factionMarkText(state, mark, dictionary.cockpitChat.encounter.factions);
          return text ? [{ mark, text }] : [];
        });
  const row = { fight, correcting: correcting || (isDm && tracking), edit: { editing, setEditing, manual, setManual } };
  const detailItem = detail ? combatantOf(state, detail) : undefined;

  /** Windows over the fight, on the track of a pursuit as well */
  const dialogs = (
    <>
      {isDm && relating && <FactionsDialog dictionary={dictionary} state={full} busy={busy === 'factions'} locked={busy !== null} onSend={(events) => send('factions', events)} onClose={() => setRelating(false)} />}
      {isDm && pausing && <PauseDialog open state={state} dictionary={dictionary} busy={busy === 'pause'} onClose={() => setPausing(false)} onPause={() => void pause(() => setPausing(false))} />}
      {initiative.call && <InitiativeDialog dictionary={dictionary} call={initiative.call} state={state} you={you} portraits={portraits} lang={lang} sheetMod={sheetMod} mods={mods} onMod={(pid, value) => setMods((all) => ({ ...all, [pid]: value }))} busy={busy === 'ready'} locked={busy !== null} onRoll={rollOwnMissing} onClose={initiative.close} />}
    </>
  );
  const afterPause = (
    <>
      {isDm && state.pauses.length > 0 && (
        <SincePause
          encounterId={loaded.encounter.id}
          state={state}
          authority={loaded.authority}
          busy={busy !== null}
          lang={lang}
          dictionary={dictionary}
          onRemove={(pid) => void send(`leave:${pid}`, [{ scope: 'all', event: { t: 'leave', pid, owed: true } }])}
        />
      )}

      {isDm && (
        <ConcentrationBack
          state={state}
          busy={busy !== null}
          dictionary={dictionary}
          onCondition={(pid, condition, on) => void send(`cond:${pid}`, [{ scope: 'all', event: { t: 'cond', pid, condition, on } }])}
        />
      )}
    </>
  );
  const reactions = prompts.map((prompt) => (
    <ReactionPrompt
      key={prompt.trigger.key}
      dictionary={dictionary}
      trigger={prompt.trigger}
      say={say}
      {...offersOf(prompt)}
      secondsLeft={prompt.left}
      onChoose={(chosen) => choose(prompt, chosen)}
      onDismiss={() => dismiss(prompt.trigger.key)}
    />
  ));
  const rerolls = !isDm && !state.ended && ownInFight.length > 0 && (
        <RerollOffers
          dictionary={dictionary}
          lang={lang}
          records={state.attacks}
          combatants={state.combatants}
          mine={mine}
          pcSheets={pcSheets}
          ownPlay={ownPlay}
          say={say}
          busy={busy !== null}
          onSend={(event) => send('reroll', [{ scope: 'all', event }])}
        />
  );
  const grabSaves = !state.ended && state.grabs.length > 0 && <GrabSaves fight={fight} />;
  /** `distance`: in a pursuit, how far a target is */
  const attackPanel = (distance?: ComponentProps<typeof AttackPanel>['distance']) => (
        <AttackPanel
          key={panelKey}
          preset={preset}
          noted={noted}
          onNote={setNoted}
          userId={userId}
          dictionary={dictionary}
          state={state}
          isDm={isDm}
          canAttackWith={(item) => isDm || mine(item)}
          pcAttacks={pcAttacks}
          pcAttackCount={attackCounts}
          pcSpells={pcSpells}
          pcSheets={pcSheets}
          lang={lang}
          pcFeatures={pcFeatures}
          pcSpeed={pcSpeed}
          pcChase={pcChase}
          exhaustionNow={fight.exhaustionNow}
          distance={distance}
          ownPlay={ownPlay}
          blockedPlay={blockedPlay}
          portraits={portraits}
          say={say}
          busy={busy !== null}
          onSend={(events) => send('attack', events)}
          sheetParts={(actor) => {
            const derived = actor.characterId && mine(actor) ? pcSheets.get(actor.characterId) : undefined;
            return actor.characterId && derived ? <TurnSheetParts dictionary={dictionary} lang={lang} name={actor.name} derived={derived} play={ownPlay.get(actor.characterId)} /> : null;
          }}
        />
  );

  const card = (
    <section className="space-y-4 rounded-xl border border-line-accent realm-surface p-3 sm:p-5" aria-labelledby="running-encounter">
      <FightHeader
        fight={fight}
        upNextText={upNextText}
        turnBar={turnBar}
        decided={decided}
        corrections={corrections}
        onCorrections={() => setCorrections((open) => !open)}
        pursuing={pursuing}
        onPursuing={() => setPursuing((open) => !open)}
        onAdd={() => setAdding((open) => !open)}
        onPause={() => setPausing(true)}
        onFactions={full.factions.length > 0 && !chasing ? () => setRelating(true) : null}
      />

      {dialogs}
      {afterPause}

      {showDecided && <FightDecided fight={fight} decided={decided} onPursue={() => setPursuing(true)} onFightOn={() => setDismissed(decided)} />}

      {isDm && pursuing && !chasing && !tracking && (
        <PursuitSetup
          dictionary={dictionary}
          lang={lang}
          campaignId={props.campaignId}
          keys={props.keys}
          state={full}
          planned={lobby ? state.planned : null}
          rules={props.pursuitRules}
          pcChase={pcChase}
          portraits={portraits}
          busy={busy === 'pursuit'}
          locked={busy !== null}
          onStart={(event) =>
            void send('pursuit', [{ scope: 'all', event }, ...(lobby ? [{ scope: 'all', event: { t: 'lobbymode', mode: 'pursuit' } } as const] : [])]).then((stored) => stored && setPursuing(false))
          }
          onClose={() => setPursuing(false)}
        />
      )}

      {chasing && (
        <PursuitPanel
          dictionary={dictionary}
          state={state}
          isDm={isDm}
          mine={mine}
          pcChase={pcChase}
          exhaustionOf={fight.exhaustionNow}
          busy={busy}
          onSend={send}
          canDistribute={!!onLoot}
          {...(isDm ? { onEnd: (withLoot: boolean, result?: EncounterResult) => void end(withLoot, result) } : {})}
        />
      )}

      {isDm && adding && addPanel}

      {isDm && state.notes && (
        <p className="whitespace-pre-wrap rounded-lg border border-line-subtle bg-surface-sunken px-3 py-2 text-xs text-fg-secondary">
          <span className="font-semibold text-fg">{t.notes}: </span>
          {state.notes}
        </p>
      )}

      {partly && (
        <Alert tone="info">
          <strong className="block">{props.loaded.preparing ? t.partly.preparing : t.partly.title}</strong>
          {props.loaded.preparing ? t.partly.soon : everFought(props.loaded, props.userId) ? t.partly.text : t.partly.watching}
        </Alert>
      )}

      {/* Without the course so far a running fight looks like this one too: every button of the lobby is off then */}
      {lobby && !partly && (
        <EncounterLobby dictionary={dictionary} state={state} you={you} isDm={isDm} mine={mine} portraits={portraits} busy={fight.course ? busy : 'locked'} onRoll={initiative.reopen} onRollMissing={rollMissing} onStart={advance} onReveal={(faction) => void send(`reveal:${faction}`, revealFaction(full, faction))} onUnveil={(pids) => void send(`unveil:${pids[0] ?? ''}`, pids.flatMap(unveil))}
          onWish={sendWish}
          onFight={() => setLobby('fight')}
          onReopen={() => setLobby('open')}
          onPursue={() => setPursuing(true)}
          lang={lang}
        />
      )}

      <div role="status" className="space-y-2 empty:hidden">
        {news.map(({ mark, text }) => (
          <p key={`${mark.seq} ${text}`} className="realm-faction-news">
            <Icon name={mark.kind === 'reveal' ? 'eye' : 'flag'} className="shrink-0 text-gold" />
            {text}
          </p>
        ))}
      </div>

      {!lobby && !chasing && state.combatants.length > 1 && (
        <InitiativeTrack
          dictionary={dictionary}
          lang={lang}
          state={state}
          next={next?.pid ?? null}
          portraits={portraits}
          onSelect={(item) => setDetail(item.pid)}
        />
      )}

      {/* Reaction prompts sit right under the track, where a player looks first (G8) */}
      {!lobby && !chasing && reactions}

      {!isDm && !partly && !myTurn && !lobby && !chasing && !state.ended && ownInFight.length > 0 && <OwnCards fight={fight} />}

      <div className="space-y-4">

      {!lobby && !chasing && current && !state.ended && (
        <section {...(myTurn ? OCCUPIED : {})} className="space-y-2" aria-labelledby="now-acting">
          <h3 id="now-acting" className={`font-semibold uppercase tracking-wider text-accent ${myTurn ? 'font-serif text-lg' : 'text-2xs'}`}>
            {myTurn ? t.yourTurn : t.nowActing}
          </h3>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border-2 border-line-accent bg-surface-hover px-3 py-3">
            <CombatantRow {...row} item={current} featured stats={myTurn && current.characterId ? <TurnStats fight={fight} item={current} characterId={current.characterId} /> : null} />
          </div>
          {myTurn && current.characterId && ownPlay.has(current.characterId) && <TurnNoteReminder dictionary={dictionary} play={ownPlay.get(current.characterId)!} />}
          {turnLines.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2" aria-label={t.thisTurn} aria-live="polite">
              {turnLines.map((record) => (
                <ActionResult key={`${record.seq}:${record.target}`} record={record} dictionary={dictionary} say={say} busy={!!busy} onDamage={mine(current) ? rollDamage : undefined} />
              ))}
            </ul>
          )}
        </section>
      )}

      {!lobby && grabSaves}
      {!state.ended && !lobby && <OwedSaves fight={fight} />}

      {!lobby && !chasing && rerolls}

      {!state.ended && !lobby && !chasing && state.combatants.length > 1 && !partly && (isDm || myTurn || ownInFight.length > 0) && attackPanel()}
      </div>

      {chasing && logCount(state) > 0 && (
        <details className="rounded-lg border border-line-subtle bg-surface">
          <summary className="cursor-pointer px-3 py-2 text-2xs font-semibold uppercase tracking-wider text-fg-muted">{formatMessage(dictionary.encounters.attack.logCount, { count: logCount(state) })}</summary>
          <div className="px-3 pb-3">{fightLog}</div>
        </details>
      )}

      {/* The lobby and pursuits keep the list in the card; the running fight shows it beside the turn */}
      {stage || (lobby && !correcting) ? null : state.combatants.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ol className="space-y-1.5" aria-label={t.order}>
          {state.combatants.map((item) => {
            const active = item.pid === state.turn && !chasing;
            return (
              <li
                key={item.pid}
                id={`combatant-${item.pid}`}
                aria-current={active ? 'true' : undefined}
                className={`flex flex-wrap items-center gap-3 rounded-lg border px-3 py-2 ${active ? 'border-line-accent bg-surface-hover' : 'border-line-subtle bg-surface'}`}
              >
                <CombatantRow {...row} item={item} compact={active && !lobby && !chasing} />
              </li>
            );
          })}
        </ol>
      )}

      {turnBar && (
        <div className="realm-turn-bar">
          <Button variant="primary" size="lg" icon="chevron-right" fullWidth busy={busy === 'turn'} disabled={!fight.course || busy !== null} onClick={advance}>
            {isDm ? t.endTurn : t.endMyTurn}
          </Button>
        </div>
      )}
    </section>
  );

  // The dice tray (S3): free rolls go to the fight as well, a player's as the own character
  const rollActor = isDm ? undefined : current && mine(current) ? current.pid : ownInFight[0]?.pid;
  const tray = !state.ended && (
    <RollLogButton
      userId={userId}
      lang={lang}
      dictionary={dictionary}
      hiddenRolls={isDm && hiddenRolls}
      onRoll={(entry, hidden) => {
        const event = trayRollEvent(entry, hidden ? undefined : rollActor);
        if (!event) {
          showToast(dictionary.characters.rolls.notSent, 'warning');
          return;
        }
        void send('roll', [hidden ? { scope: 'gm', event } : { scope: 'all', event }]);
      }}
    />
  );

  const drawer = (
    <DetailDrawer open={!!detailItem} title={detailItem?.name ?? ''} subtitle={detailItem ? (detailItem.faction?.name ?? sides[detailItem.side]) : undefined} onClose={() => setDetail(null)} closeLabel={dictionary.ui.close}>
      {detailItem && <div className="flex flex-wrap items-center gap-3"><CombatantRow {...row} item={detailItem} /></div>}
    </DetailDrawer>
  );

  if (tracking)
    return (
      <>
        {tray}
        <PursuitView
          fight={fight}
          panel={attackPanel}
          asked={preset?.key ?? null}
          log={logCount(state) > 0 ? fightLog : <p className="text-xs text-fg-muted">{dictionary.encounters.stage.noActions}</p>}
          prompts={
            <>
              {dialogs}
              {afterPause}
              {reactions}
              {grabSaves}
              {!isDm && ownInFight.length > 0 && <SlipDialog fight={fight} />}
              <OwedSaves fight={fight} />
              {rerolls}
            </>
          }
          adding={isDm && adding && addPanel}
          onAdd={() => setAdding((open) => !open)}
          onPause={() => setPausing(true)}
          onSelect={setDetail}
        />
        {drawer}
      </>
    );
  if (!stage)
    return (
      <>
        {card}
        {tray}
      </>
    );
  return (
    <>
      {tray}
      <EncounterStage
        combatants={{ title: t.order, icon: 'users', content: <FightCombatants fight={fight} picked={picked} onPicked={setPicked} onDetail={setDetail} /> }}
        log={{
          title: formatMessage(dictionary.encounters.attack.logCount, { count: logCount(state) }),
          icon: 'scroll-text',
          content:
            logCount(state) > 0 ? (
              fightLog
            ) : (
              <p className="text-xs text-fg-muted">{dictionary.encounters.stage.noActions}</p>
            ),
        }}
        extra={state.factions.length > 0 ? <FactionLegend state={state} dictionary={dictionary} /> : undefined}
        labels={{ show: dictionary.encounters.stage.showPanel, hide: dictionary.encounters.stage.hidePanel, close: dictionary.ui.close }}
      >
        {card}
      </EncounterStage>
      {drawer}
    </>
  );
}
