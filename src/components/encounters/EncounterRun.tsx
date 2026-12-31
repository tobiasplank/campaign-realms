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
import ConfirmButton from '../base/ConfirmButton';
import DetailDrawer from '../base/DetailDrawer';
import Icon from '../base/Icon';
import { later } from '../base/Later';
import Toggle from '../base/Toggle';
import '../../i18n/parts/base';
import '../../i18n/parts/campaign';
import '../../i18n/parts/characters';
import '../../i18n/parts/encounters';
import '../../i18n/parts/fightField';
import '../../i18n/parts/vocabulary';
import { trayRollEvent } from '../../lib/encounters/actions';
import { reservedCombatants } from '../../lib/encounters/arrivals';
import type { EncounterResult } from '../../lib/encounters/events';
import { factionMarkText, factionNews, revealFaction } from '../../lib/encounters/factionState';
import { logCount } from '../../lib/encounters/fightLog';
import { everFought } from '../../lib/encounters/reader';
import { decidedResult, type Combatant } from '../../lib/encounters/state';
import { attacksPerAction } from '../../lib/play/attacks';
import { formatMessage } from '../../lib/ui/format';
import { useSrdPictures } from '../../lib/srd/useSrdPicture';
import { OCCUPIED } from '../../lib/ui/occupied';
import { showToast } from '../../lib/ui/toast';
import { whenIdle } from '../../lib/ui/whenIdle';
import RollLogButton from '../play/RollLogButton';
import CombatantValues from './CombatantValues';
import type { NotedAction } from './actionPanel';
import { AttackPanel } from './EncounterAttacks';
import type * as Pursuit from './EncounterPursuit';
import EncounterStage from './EncounterStage';
import { fightActions, type Fight } from './fightActions';
import FightCombatants from './FightCombatants';
import FightEconomy from './FightEconomy';
import FightHeader from './FightHeader';
import FightNow from './FightNow';
import FightNews from './FightNews';
import InitiativeTrack from './InitiativeTrack';
import OwedSaves from './OwedSaves';
import OwnFighters, { DyingFighters, hasThrown } from './OwnFighters';
import { useUpNext } from './UpNext';
import { useInitiativeCall } from './useInitiativeCall';
import { combatantOf, useFightState, type EncounterRunProps } from './useFight';
import { usePursuitEnd } from './usePursuitEnd';
import { useFightAutomation } from './useFightAutomation';
import { useFightPrompts } from './useFightPrompts';
import '../../styles/play.css';
import '../../styles/factions.css';
import { useWide } from '../../lib/ui/useWide';
import '../../styles/fight.css';
import styles from '../../styles/fight-field.late.css?url';

export { styles };

// Pursuits are rare: their views load when they are shown (fix plan S8). The panel serves fights that began on the older lead track
const PursuitPanel = later<ComponentProps<typeof Pursuit.PursuitPanel>>(() => import('./EncounterPursuit').then((part) => ({ default: part.PursuitPanel })), { spinner: true });
const PursuitView = later(() => import('./PursuitView'), { spinner: true });
// Only before the first turn
const EncounterLobby = later(() => import('./EncounterLobby'), { spinner: true });
const PursuitSetup = later(() => import('./PursuitSetup'));
// A reaction runs against the clock: fetched once the page is quiet, before anyone is asked
const ReactionPrompt = later(() => import('./ReactionPrompt'), { ahead: true });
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
  const roomy = useWide();
  const { t, full, state, next, busy, mine, current, send, lobby, chasing, tracking, ownInFight, you, say, myTurn, unveil, advance, rollMissing, rollOwnMissing, sendWish, setLobby, sheetMod, pcSpells, mods, setMods, resolve, end, pause } = fight;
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
  /** Combatant whose full controls are open, beside the turn or in the drawer (S1) */
  const [detail, setDetail] = useState<string | null>(null);
  /** DM roles: combatants chosen for damage or healing at once (S1 quick input) */
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  /** DM roles: the relations of the factions are open */
  const [relating, setRelating] = useState(false);
  /** Everyone in the fight, or what happened, over the narrow fight */
  const [over, setOver] = useState<'everyone' | 'log' | null>(null);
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
    <FightLog dictionary={dictionary} lang={lang} state={state} isDm={isDm} busy={busy !== null} you={you} mine={(item) => (isDm ? !item.characterId : mine(item))} onResolve={(record, outcome) => void resolve(record, outcome)} />
  );
  // "You're next" from the full order: an opponent hidden from players still takes its turn (S7); kept here, because the head moves between lobby and stage
  const upNextText = useUpNext(full, (item) => !isDm && mine(item), dictionary, say);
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
  const detailItem = detail ? (combatantOf(state, detail) ?? (isDm ? reservedCombatants(full).find((item) => item.pid === detail) : undefined)) : undefined;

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
          portraits={portraits}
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
  const attackPanel = (distance?: ComponentProps<typeof AttackPanel>['distance'], columns?: Pick<ComponentProps<typeof AttackPanel>, 'split' | 'shownEconomy' | 'idle' | 'foot'>) => (
        <AttackPanel
          {...columns}
          veiled={isDm && hiddenRolls}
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

  /** The one combatant whose Action, Bonus Action and Reaction the head shows a player */
  const headed = isDm || partly || state.ended || state.round === 0 ? null : current && mine(current) ? current : ownInFight.length === 1 ? ownInFight[0] : null;
  const economyOf = (item: Combatant) =>
    item.away || item.pc?.dying || item.pc?.dead ? null : (
    <FightEconomy dictionary={dictionary} state={state} item={item} speed={item.characterId ? pcSpeed.get(item.characterId) : item.chase?.speed} exhaustion={fight.exhaustionNow(item)} />
  );
  const head = (wide: boolean) => (
    <FightHeader
      fight={fight}
      wide={wide}
      upNextText={upNextText}
      decided={decided}
      corrections={corrections}
      onCorrections={() => setCorrections((open) => !open)}
      pursuing={pursuing}
      onPursuing={() => setPursuing((open) => !open)}
      onAdd={() => setAdding((open) => !open)}
      onPause={() => setPausing(true)}
      onFactions={full.factions.length > 0 && !chasing ? () => setRelating(true) : null}
      onEveryone={stage && !(wide && isDm) ? () => setOver('everyone') : null}
      onLog={stage && !wide && logCount(state) > 0 ? () => setOver('log') : null}
      economy={wide && stage && headed ? economyOf(headed) : null}
      strip={
        stage && !(wide && isDm) && !(ownDying && !wide) && state.combatants.length > 1 ? (
          <InitiativeTrack dictionary={dictionary} lang={lang} state={state} next={next?.pid ?? null} isDm={isDm} portraits={portraits} isYou={(item) => !isDm && mine(item)} onSelect={(item) => setDetail(item.pid)} />
        ) : null
      }
    />
  );

  /** What asks or tells right now, above everything else */
  const notices = (
    <>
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

      {isDm && adding && addPanel}

      {isDm && state.notes && (
        <p className="whitespace-pre-wrap text-sm text-fg-secondary">
          <b className="text-fg">{t.notes}: </b>
          {state.notes}
        </p>
      )}

      {partly && (
        <Alert tone="info">
          <strong className="block">{props.loaded.preparing ? t.partly.preparing : t.partly.title}</strong>
          {props.loaded.preparing ? t.partly.soon : everFought(props.loaded, props.userId) ? t.partly.text : t.partly.watching}
        </Alert>
      )}

      <div role="status" className="space-y-2 empty:hidden">
        {news.map(({ mark, text }) => (
          <p key={`${mark.seq} ${text}`} className="realm-faction-news">
            <Icon name={mark.kind === 'reveal' ? 'eye' : 'flag'} className="shrink-0 text-gold" />
            {text}
          </p>
        ))}
      </div>

      {/* Reaction prompts stand right under the head, where a player looks first (G8) */}
      {stage && reactions}
      {!lobby && grabSaves}
      {!state.ended && !lobby && <OwedSaves fight={fight} />}
      {stage && rerolls}
    </>
  );

  // One main button at a time: open saving throws of the creatures and the end of a decided fight come first
  const savesFirst = isDm && fight.owedMonsterSaves.length > 0;
  /** Every character of this player lies on the ground: nothing to choose, only the death saving throw */
  const down = !isDm && ownInFight.length > 0 && ownInFight.every((item) => item.pc?.dying || item.pc?.dead);
  const dying = isDm ? current?.pc?.dying === true : down && ownInFight.some((item) => item.pc?.dying);
  /** The death saving throw of this turn is still to come */
  const throwFirst = dying && !!current && !hasThrown(state, current.pid);
  /** Every character of this player got away, was caught or left */
  const out = !isDm && ownInFight.length > 0 && ownInFight.every((item) => item.away);
  const endTurn = (primary: boolean) => throwFirst ? (
    <ConfirmButton variant="secondary" size="md" className="w-full" confirmLabel={dictionary.fightField.own.skipSave} busy={busy === 'turn'} disabled={!fight.course || busy !== null} onConfirm={advance}>
      {t.endTurn}
    </ConfirmButton>
  ) : (
    <Button variant={primary && !savesFirst && !showDecided ? 'primary' : undefined} fullWidth busy={busy === 'turn'} disabled={!fight.course || busy !== null} onClick={advance}>
      {!state.turn ? t.startFight : t.endTurn}
    </Button>
  );
  const fights = !state.ended && state.combatants.length > 1 && !partly && (isDm ? !dying : (myTurn || ownInFight.length > 0) && !down) && !out;
  const now = (records: ComponentProps<typeof FightNow>['records']) => current && !state.ended && <FightNow fight={fight} current={current} economy={isDm ? economyOf(current) : null} records={records} onOpen={setDetail} />;
  const hiddenToggle = isDm && fight.onHiddenRolls && !state.ended && (
    <div className="realm-surface realm-fight-switches">
      <Toggle checked={hiddenRolls} onChange={fight.onHiddenRolls} label={t.hiddenRolls} description={t.hiddenRollsHint} />
    </div>
  );
  /** Instead of the turn: the reader's characters lie dying */
  const ownDying = !isDm && dying && !state.ended && !partly;
  const turn = (wide: boolean) => (
    <div {...(myTurn ? OCCUPIED : {})} className="space-y-4">
      {ownDying && <DyingFighters fight={fight} />}
      {!wide && !isDm && !partly && !state.ended && ownInFight.length > 0 && !ownDying && <OwnFighters fight={fight} wide={false} economyOf={(item) => (state.round > 0 ? economyOf(item) : null)} onOpen={setDetail} />}
      {(isDm || (!fights && !(ownDying && myTurn))) && now(isDm ? [] : turnLines)}
      {!isDm && !wide && fights && !myTurn && turnLines.length > 0 && now(turnLines)}
      {fights &&
        attackPanel(undefined, {
          split: wide && !isDm,
          shownEconomy: isDm ? (current?.pid ?? null) : wide ? (headed?.pid ?? null) : 'own',
          idle: now(turnLines),
          foot: wide && fight.mayEnd ? endTurn : undefined,
        })}
      {out && !state.ended && !partly && <p className="text-sm text-fg-secondary">{ownInFight[0]?.arrives != null ? formatMessage(t.youArrive, { round: ownInFight[0].arrives }) : dictionary.fightField.own.out}</p>}
      {hiddenToggle}
      {wide && !fights && fight.mayEnd && endTurn(true)}
      {!wide && fight.mayEnd && <div className="realm-turn-bar">{endTurn(true)}</div>}
    </div>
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

  const values = (item: Combatant, beside?: ComponentProps<typeof CombatantValues>['beside']) => <CombatantValues {...row} item={item} beside={beside} />;
  const drawer = (
    <DetailDrawer open={!!detailItem} title={detailItem?.name ?? ''} subtitle={detailItem ? (detailItem.faction?.name ?? sides[detailItem.side]) : undefined} onClose={() => setDetail(null)} closeLabel={dictionary.ui.close}>
      {detailItem && values(detailItem)}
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
          onLog={logCount(state) > 0 ? () => setOver('log') : null}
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
        <DetailDrawer open={over === 'log'} title={t.head.happened} onClose={() => setOver(null)} closeLabel={dictionary.ui.close}>
          {over === 'log' && fightLog}
        </DetailDrawer>
        {drawer}
      </>
    );
  if (!stage)
    return (
      <>
        <section className="realm-stage" aria-labelledby="running-encounter">
          {head(roomy)}
          <div className="realm-stage__notices space-y-4">{notices}</div>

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

          {chasing && logCount(state) > 0 && (
            <details className="realm-field-fold">
              <summary>{formatMessage(dictionary.encounters.attack.logCount, { count: logCount(state) })}</summary>
              <div className="realm-field-fold__body">{fightLog}</div>
            </details>
          )}

          {lobby && !correcting ? null : state.combatants.length === 0 ? (
            <p className="text-sm text-fg-secondary">{t.empty}</p>
          ) : (
            <FightCombatants fight={fight} picked={picked} onPicked={setPicked} onDetail={setDetail} />
          )}
          {hiddenToggle}
        </section>
        {tray}
        {drawer}
      </>
    );

  const chosen = isDm ? (detailItem ?? current) : null;
  const everyone = <FightCombatants fight={fight} picked={picked} onPicked={setPicked} onDetail={setDetail} />;
  const legend = state.factions.length > 0 && <FactionLegend state={state} dictionary={dictionary} />;
  const happened = logCount(state) > 0 && (
    <section className="space-y-2" aria-labelledby="fight-happened">
      <div className="flex items-baseline justify-between gap-3">
        <h3 id="fight-happened" className="realm-fight-heading">
          {t.head.happened}
        </h3>
        <Button size="sm" aria-haspopup="dialog" onClick={() => setOver('log')}>
          {t.head.everything}
        </Button>
      </div>
      <FightNews fight={fight} />
    </section>
  );
  return (
    <>
      {tray}
      <EncounterStage
        isDm={isDm}
        head={head}
        notices={notices}
        order={
          <section className="space-y-2" aria-labelledby="fight-order">
            <div className="flex items-baseline justify-between gap-3">
              <h3 id="fight-order" className="realm-fight-heading">
                {t.head.order}
              </h3>
              <Button size="sm" icon="plus" aria-pressed={adding} onClick={() => setAdding((open) => !open)}>
                {t.head.add}
              </Button>
            </div>
            <FightCombatants fight={fight} picked={picked} onPicked={setPicked} onDetail={(pid) => setDetail(pid)} chosen={chosen?.pid ?? null} onCorrections={() => setCorrections((open) => !open)} correcting={corrections} />
          </section>
        }
        turn={(wide) => (
          <>
            {turn(wide)}
            {wide && isDm && <div className="mt-6">{happened}</div>}
          </>
        )}
        aside={
          isDm ? (
            <>
              {chosen ? <section aria-label={chosen.name}>{values(chosen, { onClose: detailItem ? () => setDetail(null) : null })}</section> : <p className="text-sm text-fg-secondary">{t.head.pickOne}</p>}
              {legend}
            </>
          ) : (
            <>
              {!partly && !state.ended && <OwnFighters fight={fight} wide dying={ownDying} onOpen={setDetail} />}
              {happened}
              {legend}
            </>
          )
        }
        drawers={(wide) => (
          <>
            {!(wide && isDm) && drawer}
            <DetailDrawer open={over !== null} title={over === 'log' ? t.head.happened : t.head.everyone} onClose={() => setOver(null)} closeLabel={dictionary.ui.close}>
              {over === 'log' ? fightLog : over === 'everyone' ? <div className="space-y-6">{everyone}{legend}</div> : null}
            </DetailDrawer>
          </>
        )}
      />
    </>
  );
}
