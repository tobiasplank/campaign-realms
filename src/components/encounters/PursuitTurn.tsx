/**
 * Whose turn it is in a pursuit and what it may still do (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): run or sprint, attack instead, tear loose, give up. The
 * numbers come from chaseTurn.ts. One list holds every way to act and a green
 * button takes the chosen one; what stands in the way is chosen beside it, on
 * a narrow page in a window before the roll (redesign, stage 7).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import '../../i18n/parts/chase';
import '../../i18n/parts/encounters';
import type { ActionCost } from '../../lib/encounters/events';
import { chaseAttacks, chaseGrabs, chaseTurn, choiceOf, firstAim, reachOn, runEvent, saveAfter, sprintsOf, strikesTaken, wayOf } from '../../lib/encounters/chaseTurn';
import { chaseLogLines } from '../../lib/encounters/chaseLog';
import type { Hurdle, Way } from '../../lib/encounters/complicationEvents';
import { helperOf, helpTargets, hurdlesOf, ideaWayOf, type OpenHurdle } from '../../lib/encounters/complications';
import type { SprintCost } from '../../lib/encounters/events';
import { grabEvent, tearEvent } from '../../lib/encounters/grabbing';
import { roleOn } from '../../lib/encounters/trackView';
import { exhaustionPenalty, skillBonus, type ChaseValues } from '../../lib/encounters/pursuit';
import { BESIDE_FEET } from '../../lib/encounters/pursuitTrack';
import type { Combatant } from '../../lib/encounters/state';
import { spendUses, spentUses } from '../../lib/play/state';
import { attacksPerAction } from '../../lib/play/attacks';
import { formatMessage } from '../../lib/ui/format';
import { scrollBehavior } from '../../lib/ui/motion';
import { formatMeasure, unbroken } from '../../lib/ui/units';
import Button from '../base/Button';
import Checkbox from '../base/Checkbox';
import Dialog from '../base/Dialog';
import ConfirmBar from '../base/ConfirmBar';
import Icon, { type IconName } from '../base/Icon';
import SegmentedControl from '../base/SegmentedControl';
import { ActionCard } from './ActionCards';
import { ACTION_LIST } from './actionPanel';
import ActionResult from './ActionResult';
import { signed } from './actionTexts';
import CombatantAvatar from './CombatantAvatar';
import type { Fight } from './fightActions';
import PursuitAttack from './PursuitAttack';
import PursuitHurdle, { HurdleNotice } from './PursuitHurdle';
import { Breath } from './PursuitTrack';
import '../../styles/fight.css';

type Move = 'walk' | SprintCost | 'tear' | 'throw' | 'help' | 'attack' | 'leave';

const isSprint = (move: Move | null): move is SprintCost => move === 'action' || move === 'bonus' || move === 'both';

interface PursuitTurnProps {
  fight: Fight;
  current: Combatant;
  /** The reader acts for it: its player or a DM role */
  acts: boolean;
  /** Room for two columns */
  wide: boolean;
  /** The button that ends the turn; `primary` once nothing else is left to do. Null where the reader may not */
  finish: ((primary: boolean) => ReactNode) | null;
  /** Opens the fight's own actions, and those once they are open */
  more: ReactNode;
  panel: ReactNode;
  /** Below what stands in the way */
  aside: ReactNode;
}

export default function PursuitTurn({ fight, current, acts, wide, finish, more, panel, aside }: PursuitTurnProps) {
  const { dictionary, lang, state, isDm, busy, send, pcChase, pcAttacks, pcSheets, pcFeatures, ownPlay, ownInFight, portraits, nameOf, say, mine, rollDamage, saveMod } = fight;
  const t = dictionary.chase.turn;
  const { tear: tearTexts, attack: attackTexts, grab: grabTexts } = dictionary.chase;
  const [move, setMove] = useState<Move | null>(null);
  const [attacking, setAttacking] = useState(false);
  /** A narrow page asks how to get past before it rolls */
  const [passing, setPassing] = useState(false);
  const [push, setPush] = useState(true);
  const [together, setTogether] = useState(true);
  const [aim, setAim] = useState<string | null>(null);
  const [ways, setWays] = useState<Partial<Record<Hurdle, number>>>({});
  const [helped, setHelped] = useState<string | null>(null);
  const [holder, setHolder] = useState<string | null>(null);
  const [skill, setSkill] = useState<'athletics' | 'acrobatics' | null>(null);
  const resultsRef = useRef<HTMLDivElement>(null);
  /** An attack was just made here: its result comes into view once it is there (on phones it stood above the screen) */
  const [struck, setStruck] = useState(false);
  const strokes = state.attacks.length + state.grabs.length;
  const seenStrokes = useRef(strokes);
  useEffect(() => {
    if (struck && strokes > seenStrokes.current) {
      resultsRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      setStruck(false);
    }
    if (!struck) seenStrokes.current = strokes;
  }, [struck, strokes]);

  const feet = (value: number) => unbroken(formatMeasure(value, 'foot', lang));
  const names = (pids: readonly string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(pids.map(nameOf));
  const plural = (forms: { one: string; other: string }, count: number) => (new Intl.PluralRules(lang).select(count) === 'one' ? forms.one : forms.other);
  const bodyOf = (item: Combatant): ChaseValues | null | undefined => (item.characterId ? pcChase.get(item.characterId) : item.chase);
  const working = busy !== null;
  /** "You" for the player on turn, the name for DM roles */
  const you = acts && !isDm;
  // Whoever stands at the side of the way acts as in a fight
  const takesPart = roleOn(state, current.pid) !== null;
  const turn = takesPart ? chaseTurn(state, current.pid) : null;
  const runner = state.track?.runners.find((entry) => entry.pid === current.pid);

  /** The way to act stays in view on a narrow page */
  const actions = (main: ReactNode, rest: ReactNode) => (
    <>
      {main && <div className={wide ? 'realm-chase-actions' : 'realm-turn-bar'}>{main}{wide && rest}</div>}
      {(!wide || !main) && rest && <div className="realm-chase-actions">{rest}</div>}
    </>
  );
  const button = ({ label, icon, disabled, onClick }: { label: string; icon: IconName; disabled: boolean; onClick: () => void }) => (
    <Button variant="primary" icon={icon} fullWidth={!wide} disabled={disabled} onClick={onClick}>
      {label}
    </Button>
  );
  const columns = (main: ReactNode, side: ReactNode) => (
    <div className="realm-chase-columns">
      <div>{main}</div>
      <div>{side}</div>
    </div>
  );

  /** Where it stands to the reader's own character, for players who wait */
  const seen = () => {
    const own = ownInFight.map((item) => state.track?.runners.find((entry) => entry.pid === item.pid && entry.out === null)).find(Boolean);
    if (!own || !turn || turn.runner.position === own.position) return null;
    const apart = own.position - turn.runner.position;
    return say(apart > 0 ? t.behindYou : t.aheadOfYou, { name: own.pid }, { distance: feet(Math.abs(apart)) });
  };

  const head = (
    <div className="flex items-center gap-3">
      {!you && <CombatantAvatar combatant={current} portraits={portraits} size="md" className="realm-fight-portrait" />}
      <div className="min-w-0 flex-1">
        <h3 className="realm-fight-heading">{say(acts && turn ? t.ask : t.of, { name: current.pid })}</h3>
        <p className="flex flex-wrap gap-x-4 text-2xs text-fg-secondary empty:hidden">
          {!turn && <span>{say(!runner ? t.outside : takesPart ? t.out : t.wayside, { name: current.pid })}</span>}
          {turn && turn.heldBy.length > 0 && <span className="text-warning">{say(you ? t.heldBy : t.heldOther, { names: turn.heldBy.map((hold) => hold.by) })}</span>}
          {turn && turn.exhaustion > 0 && <span className="text-warning">{formatMessage(t.exhaustion, { level: turn.exhaustion })}</span>}
          {turn && isDm && turn.aims[0] && <span>{formatMessage(t.toAim, { distance: feet(Math.abs(turn.aims[0].feet)), name: nameOf(turn.aims[0].pid) })}</span>}
          {!acts && <span>{seen()}</span>}
        </p>
      </div>
    </div>
  );
  /** How far it gets and how much breath is left */
  const means = turn && (
    <p className="realm-chase-means">
      {turn.heldBy.length === 0 && <span>{formatMessage(t.speed, { distance: feet(turn.feet) })}</span>}
      <span className="inline-flex items-center gap-2">
        {t.breath}
        <Breath runner={turn.runner} dictionary={dictionary} />
      </span>
    </p>
  );

  const recent = state.attacks.filter((record) => record.pid === current.pid && record.seq > state.turnSeq);
  const logTexts = { t: dictionary.chase.log, abilities: dictionary.rules.abilities, skills: dictionary.rules.skills, lang, say };
  const lines = [
    ...state.chaseMarks.filter((mark) => (mark.kind === 'run' && mark.run.pid === current.pid) || (mark.kind === 'obstruct' && mark.pid === current.pid)).map((chase) => ({ seq: chase.seq, lines: chaseLogLines({ chase }, logTexts) })),
    ...state.breaks.filter((record) => record.pid === current.pid).map((tear) => ({ seq: tear.seq, lines: chaseLogLines({ tear }, logTexts) })),
    ...state.grabs.filter((record) => record.pid === current.pid).map((grab) => ({ seq: grab.seq, lines: chaseLogLines({ grab }, logTexts) })),
  ]
    .filter((entry) => entry.seq > state.turnSeq)
    .sort((a, b) => a.seq - b.seq);
  const results = (lines.length > 0 || recent.length > 0) && (
    <div ref={resultsRef} className="space-y-2" aria-live="polite">
      <h4 className="realm-fight-heading">{t.thisTurn}</h4>
      <ul className="realm-surface realm-list-rule">
        {lines.map((entry) => (
          <li key={entry.seq} className="px-3 py-2 text-sm text-fg">
            {entry.lines.join(' ')}
          </li>
        ))}
        {recent.map((record) => (
          <ActionResult key={`${record.seq}:${record.target}`} record={record} dictionary={dictionary} say={say} busy={working} onDamage={isDm || mine(current) ? rollDamage : undefined} />
        ))}
      </ul>
    </div>
  );

  if (!acts || !turn) {
    return columns(
      <>
        {head}
        {results}
        {turn && means}
        {panel}
        {actions(finish?.(true) ?? null, more)}
      </>,
      aside,
    );
  }

  const held = turn.heldBy.length > 0;
  const play = current.characterId ? ownPlay.get(current.characterId) : undefined;
  /** A feature that takes the Dash as a Bonus Action (Cunning Action) */
  const quick = current.characterId ? pcFeatures.get(current.characterId)?.find((entry) => entry.kind === 'acts' && entry.cost === 'bonus' && entry.acts?.includes('dash')) : undefined;
  const usesLeft = quick?.use && play ? (play.limits.uses.find((use) => use.key === quick.use)?.max ?? 0) - spentUses(play.state, quick.use) : 0;
  const quickReady = !!quick && !current.spent.includes('bonus' satisfies ActionCost) && (!quick.use || usesLeft >= (quick.spend ?? 1));

  const options = current.characterId ? (pcAttacks.get(current.characterId) ?? []) : current.attacks;
  const derived = current.characterId ? pcSheets.get(current.characterId) : undefined;
  const strikes = strikesTaken(state, current.pid);
  const strikesMax = Math.max(1, derived ? attacksPerAction(derived.sheet) : current.multi.length);
  const mayStrike = !turn.acted || (strikes > 0 && strikes < strikesMax);

  const canRun = !held && !turn.ran && turn.feet > 0;
  const quarry = turn.role === 'quarry';
  /** Only where something can stand in the way at all */
  const helpable = !!turn.track.surroundings || !quarry ? helpTargets(state, current.pid) : [];
  const throws = quarry && turn.track.pursuits.some((pursuit) => pursuit.quarry.includes(current.pid) && pursuit.pursuers.length > 0);
  const possible: Record<Move, boolean> = { walk: canRun, action: canRun && !turn.acted, bonus: canRun && quickReady, both: canRun && quickReady && !turn.acted, tear: held && !turn.acted, throw: throws && !turn.acted, help: helpable.length > 0 && !turn.acted, attack: mayStrike, leave: true };
  const fallback: Move | null = possible.tear ? 'tear' : possible.action ? 'action' : possible.walk ? 'walk' : null;
  const chosen = move !== null && possible[move] ? move : fallback;
  const sprint = isSprint(chosen) ? chosen : null;
  const leaving = chosen === 'leave';

  const target = turn.aims.find((entry) => entry.pid === aim) ?? turn.aims[0] ?? null;
  const way = wayOf(turn, sprint);
  const { rules } = turn.track;
  const pushes = sprint !== null && (target === null || target.feet > way);
  const mates = isDm && (sprint === 'action' || chosen === 'walk') ? turn.mates : [];
  const runs = [current.pid, ...(together ? mates.map((mate) => mate.pid) : [])];
  const dc = saveAfter(turn, sprint);
  const grabDc = bodyOf(current)?.grab;

  const bonusOf = (item: Combatant, option: Way) => ('skill' in option ? skillBonus(bodyOf(item), option.skill) : saveMod(item, option.save));
  /** What the run has to get past; its rolls go with it */
  const open = canRun ? hurdlesOf(state, current.pid) : [];
  const idea = (turn.track.complication?.round === state.round && turn.track.complication.ideas.find((entry) => entry.pid === current.pid)) || null;
  const wayFor = (hurdle: OpenHurdle) => {
    const index = ways[hurdle.hurdle] ?? ideaWayOf(hurdle) ?? 0;
    return hurdle.ways[index] ? index : 0;
  };
  const helper = helperOf(state, current.pid);

  const run = async () => {
    // Help counts for the first thing in the way
    const past = open.map((hurdle, index) => ({ hurdle: hurdle.hurdle, way: wayFor(hurdle), mode: helper && index === 0 ? ('advantage' as const) : ('normal' as const) }));
    const event = runEvent(state, runs, { sprint, push: pushes && push, aim: target?.pid ?? null, past }, bodyOf, undefined, bonusOf);
    if (event.runs.length === 0) return;
    setPassing(false);
    const stored = await send('run', [{ scope: 'all', event }]);
    if (stored && quick?.use && play && (sprint === 'bonus' || sprint === 'both')) play.update(spendUses(play.limits, quick.use, quick.spend ?? 1));
  };

  const askIdea = async (text: string) => {
    const stored = await send('idea', [{ scope: 'all', event: { t: 'idea', round: state.round, pid: current.pid, text } }]);
    // The way the DM names is taken then, unless another is chosen meanwhile
    if (stored) setWays(({ thrown }) => ({ thrown }));
    return stored;
  };

  const costText = (kind: SprintCost) => {
    const save = saveAfter(turn, kind);
    const left = Math.max(0, turn.runner.breath - turn.runner.sprints);
    const breath = Math.min(sprintsOf(kind), left);
    return [breath > 0 ? formatMessage(plural(t.breathCost, breath), { count: breath }) : null, save === null ? null : formatMessage(t.saveCost, { dc: save })].filter((part): part is string => part !== null);
  };
  const reason = held ? (you ? t.cannotRun : t.cannotRunOther) : turn.ran ? t.alreadyRan : turn.feet === 0 ? t.noWay : null;
  const sprintDetail = (kind: SprintCost, text: string) => {
    if (reason) return reason;
    if (kind !== 'bonus' && turn.acted) return t.noAction;
    return formatMessage(text, { distance: feet(wayOf(turn, kind)), feature: quick?.name ?? '', breath: new Intl.ListFormat(lang, { type: 'conjunction' }).format(costText(kind)) });
  };
  const runCards = (
    <>
      <ActionCard radio icon="footprints" label={t.sprint} detail={sprintDetail('action', t.sprintDetail)} pressed={chosen === 'action'} disabled={!possible.action} onClick={() => setMove('action')} />
      <ActionCard radio icon="arrow-right" label={t.walk} detail={reason ?? (turn.acted ? feet(turn.feet) : formatMessage(you ? t.walkDetail : t.walkDetailOther, { distance: feet(turn.feet) }))} pressed={chosen === 'walk'} disabled={!possible.walk} onClick={() => setMove('walk')} />
      {quick && !held && (
        <>
          <ActionCard radio icon="footprints" label={t.bonusSprint} detail={sprintDetail('bonus', t.bonusSprintDetail)} pressed={chosen === 'bonus'} disabled={!possible.bonus} onClick={() => setMove('bonus')} />
          <ActionCard radio icon="footprints" label={t.doubleSprint} detail={sprintDetail('both', t.doubleSprintDetail)} pressed={chosen === 'both'} disabled={!possible.both} onClick={() => setMove('both')} />
        </>
      )}
    </>
  );

  const attackDetail = () => {
    if (!mayStrike) return t.noAction;
    const attacks = chaseAttacks(state, turn, options, (weapon) => formatMessage(attackTexts.thrown, { weapon }));
    const ready = attacks.find((entry) => entry.usable);
    if (ready) return formatMessage(t.attackReach, { attack: ready.option.name, name: nameOf(firstAim(ready.targets) ?? '') });
    const grabs = grabDc === undefined ? null : chaseGrabs(state, turn);
    const near = grabs?.usable ? firstAim(grabs.targets) : null;
    if (near) return formatMessage(t.attackReach, { attack: grabTexts.hold, name: nameOf(near) });
    const closest = attacks.filter((entry) => !entry.spent && entry.targets.length > 0).sort((a, b) => a.targets[0].reached.missing - b.targets[0].reached.missing)[0];
    if (closest) return formatMessage(t.attackShort, { attack: closest.option.name, distance: feet(closest.targets[0].reached.missing) });
    return attacks.length > 0 ? attackTexts.noneNow : t.attackNone;
  };
  const side = quarry ? ('quarry' as const) : ('pursuer' as const);
  const leaveDetail = you ? (quarry ? (held ? t.giveUpHeld : t.giveUpQuarry) : t.giveUpPursuer) : formatMessage(t.giveUpOther[side], { name: current.name });
  const actionCards = (
    <>
      <ActionCard radio icon="swords" label={strikes > 0 && mayStrike ? t.attackAgain : t.attack} detail={attackDetail()} pressed={chosen === 'attack'} disabled={!mayStrike} onClick={() => setMove('attack')} />
      {throws && !held && <ActionCard radio icon="package" label={t.throw} detail={turn.acted ? t.noAction : t.throwDetail} pressed={chosen === 'throw'} disabled={!possible.throw} onClick={() => setMove('throw')} />}
      {helpable.length > 0 && !held && (
        <ActionCard radio icon="heart-handshake" label={t.help} detail={turn.acted ? t.noAction : helpable.length === 1 ? formatMessage(t.helpDetail, { name: nameOf(helpable[0]) }) : t.helpDetailMany} pressed={chosen === 'help'} disabled={!possible.help} onClick={() => setMove('help')} />
      )}
      <ActionCard radio icon={quarry ? 'flag' : 'undo'} label={quarry ? t.giveUp : t.turnBack} detail={leaveDetail} pressed={leaving} disabled={false} onClick={() => setMove('leave')} />
    </>
  );
  const leaveBar = leaving && (
    <ConfirmBar
      cancel={t.keepRunning[side]}
      onClose={() => setMove(null)}
      confirm={{ key: 'leave', text: say(t.giveUpAsk[side], { name: current.pid }), label: t.giveUpYes[side], run: async () => void (await send(`giveup:${current.pid}`, [{ scope: 'all', event: { t: 'giveup', pid: current.pid, on: true, run: true } }])) }}
    />
  );

  const waiting = state.grabs.filter((grab) => grab.pid === current.pid && grab.outcome === 'pending');
  const letGo = turn.holding.length > 0 && (
    <div className="flex flex-wrap gap-2">
      {turn.holding.map((hold) => (
        <Button key={hold.target} icon="handshake" disabled={working} onClick={() => void send('letgo', [{ scope: 'all', event: { t: 'letgo', by: current.pid, target: hold.target } }])}>
          {formatMessage(grabTexts.letGo, { name: nameOf(hold.target) })}
        </Button>
      ))}
    </div>
  );

  if (attacking && mayStrike) {
    return columns(
      <>
        {results}
        <PursuitAttack
          key={choiceOf(state, turn)}
          dictionary={dictionary}
          lang={lang}
          state={state}
          turn={turn}
          options={options}
          grab={grabDc}
          portraits={portraits}
          isDm={isDm}
          busy={working}
          sheet={current.characterId ? pcSheets.get(current.characterId) : undefined}
          onSend={async (events) => {
            setStruck(true);
            const stored = await send('attack', events);
            if (stored) setAttacking(false);
            else setStruck(false);
            return stored;
          }}
          onBack={() => setAttacking(false)}
          say={say}
          action={(props) => actions(button(props), null)}
        />
      </>,
      <>
        {means}
        {aside}
      </>,
    );
  }

  if (held) {
    const hold = turn.heldBy.find((entry) => entry.by === holder) ?? turn.heldBy[0];
    const skills = derived ? { athletics: derived.sheet.skills.athletics.bonus, acrobatics: derived.sheet.skills.acrobatics.bonus } : null;
    const penalty = exhaustionPenalty(turn.exhaustion);
    const better = skills && skills.acrobatics > skills.athletics ? 'acrobatics' : 'athletics';
    const mod = (skills ? skills[skill ?? better] : (bodyOf(current)?.run ?? 0)) - penalty;
    const walk = wayOf({ ...turn, item: { ...current, conditions: current.conditions.filter((condition) => condition !== 'grappled') } }, null);
    const now = turn.heldBy.some((entry) => entry.round < state.round);
    return columns(
      <>
        {head}
        {results}
        <div className={ACTION_LIST} role="radiogroup" aria-label={say(t.ask, { name: current.pid })}>
          {turn.heldBy.map((entry) => (
            <ActionCard
              key={entry.by}
              radio icon="handshake"
              label={turn.heldBy.length > 1 ? formatMessage(tearTexts.cardOf, { name: nameOf(entry.by) }) : tearTexts.card}
              detail={turn.acted ? t.noAction : formatMessage(tearTexts.detail, { dc: entry.dc })}
              pressed={chosen === 'tear' && entry === hold}
              disabled={turn.acted}
              onClick={() => { setMove('tear'); setHolder(entry.by); }}
            />
          ))}
          {actionCards}
        </div>
        {leaveBar}
        {quarry && (
          <p className="flex items-start gap-2 text-sm text-fg-secondary">
            <Icon name="info" className="mt-0.5 shrink-0 text-gold" />
            {you && !turn.acted && !turn.ran ? formatMessage(now ? tearTexts.hint : tearTexts.hintLater, { distance: feet(walk) }) : tearTexts.hintOther}
          </p>
        )}
        {chosen === 'tear' && skills && (
          <SegmentedControl
            label={tearTexts.skill}
            value={skill ?? better}
            options={(['athletics', 'acrobatics'] as const).map((value) => ({ value, label: `${dictionary.rules.skills[value]} ${signed(skills[value] - penalty)}` }))}
            onChange={setSkill}
          />
        )}
        {panel}
        {actions(
          chosen === 'tear'
            ? button({ label: you ? tearTexts.go : formatMessage(tearTexts.goFor, { name: current.name }), icon: 'dices', disabled: working, onClick: () => void send('break', [{ scope: 'all', event: tearEvent(hold, mod) }]) })
            : chosen === 'attack'
              ? button({ label: t.attack, icon: 'swords', disabled: working, onClick: () => setAttacking(true) })
              : leaving
                ? null
                : (finish?.(true) ?? null),
          <>
            {chosen !== null && finish?.(false)}
            {more}
          </>,
        )}
      </>,
      <>
        {means}
        {aside}
      </>,
    );
  }

  const rolls = open.length > 0 || (sprint !== null && (dc !== null || (pushes && push)));
  const runLabel = () => {
    if (runs.length > 1) return formatMessage(sprint ? t.goGroup : t.goGroupWalk, { count: runs.length });
    if (!sprint) return you ? (open.length > 0 ? t.goWalkRoll : t.goWalk) : formatMessage(t.goWalkFor, { name: current.name });
    if (!you) return formatMessage(t.goSprintFor, { name: current.name });
    return rolls ? t.goSprint : t.goSprintPlain;
  };
  const helping = helpable.find((pid) => pid === helped) ?? helpable[0];
  const act = () => {
    if (chosen === 'throw') return button({ label: you ? t.throw : formatMessage(t.throwFor, { name: current.name }), icon: 'package', disabled: working, onClick: () => void send('obstruct', [{ scope: 'all', event: { t: 'obstruct', pid: current.pid } }]) });
    if (chosen === 'help') return button({ label: formatMessage(t.helpGo, { name: nameOf(helping) }), icon: 'heart-handshake', disabled: working, onClick: () => void send('help', [{ scope: 'all', event: { t: 'act', pid: current.pid, action: 'help', target: helping } }]) });
    if (chosen === 'attack') return button({ label: t.attack, icon: 'swords', disabled: working, onClick: () => setAttacking(true) });
    return button({ label: runLabel(), icon: rolls ? 'dices' : 'footprints', disabled: working, onClick: () => (!wide && open.length > 0 ? setPassing(true) : void run()) });
  };
  const runsNow = chosen === 'walk' || sprint !== null;
  // The grab a pursuer may try when its sprint ends beside the quarry
  const within = target !== null && turn.role === 'pursuer' && rules.sprintGrab && grabDc !== undefined && sprint !== null && target.feet - way - (pushes && push ? rules.pushFeet : 0) <= BESIDE_FEET;
  const grabbable = grabDc === undefined ? [] : turn.grabs.filter((pid) => (reachOn(state, current.pid, pid, { reach: BESIDE_FEET })?.missing ?? 1) === 0);

  const hurdles = open.map((hurdle, index) => (
    <PursuitHurdle
      key={hurdle.hurdle}
      dictionary={dictionary}
      lang={lang}
      open={hurdle}
      way={wayFor(hurdle)}
      onWay={(next) => setWays({ ...ways, [hurdle.hurdle]: next })}
      bonusOf={(option) => bonusOf(current, option) - exhaustionPenalty(turn.exhaustion)}
      helper={helper && index === 0 ? nameOf(helper) : null}
      you={you}
      idea={hurdle.hurdle === 'scene' ? idea : null}
      onIdea={you && hurdle.hurdle === 'scene' ? askIdea : undefined}
      busy={working}
    />
  ));
  const done = turn.ran && turn.acted && grabbable.length === 0 && !(mayStrike && strikes > 0) && waiting.length === 0;

  return columns(
    <>
      {results}
      {waiting.map((grab) => (
        <p key={grab.seq} role="status" className="flex items-center gap-2 text-sm text-warning">
          <Icon name="hourglass" className="shrink-0" />
          {formatMessage(t.waits, { name: nameOf(grab.target) })}
        </p>
      ))}
      {grabbable.map((pid) => (
        <div key={pid} className="realm-surface realm-chase-now">
          <p>{formatMessage(t.grabNowHint, { name: nameOf(pid) })}</p>
          <Button icon="handshake" disabled={working} onClick={() => void send('grab', [{ scope: 'all', event: grabEvent(state, current.pid, pid, grabDc ?? 0, 'hold', true) }])}>
            {formatMessage(t.grabNow, { name: nameOf(pid) })}
          </Button>
        </div>
      ))}
      {!wide && means}
      {!wide && open.map((hurdle) => <HurdleNotice key={hurdle.hurdle} dictionary={dictionary} lang={lang} open={hurdle} />)}
      {canRun && idea?.answer === 'free' && (
        <p role="status" className="flex items-start gap-2 text-sm text-fg-secondary">
          <Icon name="check" className="mt-0.5 shrink-0 text-gold" />
          {you ? dictionary.chase.hurdle.ideaFree : dictionary.chase.hurdle.ideaFreeOther}
        </p>
      )}
      {done ? (
        <p className="text-sm text-fg-secondary">{t.done}</p>
      ) : (
        <div className="space-y-3">
          {head}
          <div className={`${ACTION_LIST} realm-chase-choices`} role="radiogroup" aria-label={say(t.ask, { name: current.pid })}>
            {!turn.ran && runCards}
            {actionCards}
          </div>
          {runsNow && turn.aims.length > 1 && (
            <div className="space-y-1">
              <p className="text-xs text-fg-secondary">{t.after}</p>
              <SegmentedControl label={t.after} value={target?.pid ?? null} options={turn.aims.map((entry) => ({ value: entry.pid, label: nameOf(entry.pid) }))} onChange={setAim} />
            </div>
          )}
          {(pushes || mates.length > 0) && (
            <div className="realm-surface realm-fight-switches">
              {pushes && <Checkbox checked={push} onChange={setPush} label={formatMessage(t.push, { dc: rules.pushDc, distance: feet(rules.pushFeet) })} />}
              {mates.length > 0 && <Checkbox checked={together} onChange={setTogether} label={formatMessage(plural(t.mates, mates.length), { names: names(mates.map((mate) => mate.pid)) })} />}
            </div>
          )}
          {chosen === 'help' && helpable.length > 1 && <SegmentedControl label={t.helpWhom} value={helping} options={helpable.map((pid) => ({ value: pid, label: nameOf(pid) }))} onChange={setHelped} />}
          {leaveBar}
        </div>
      )}
      {letGo}
      {within && (
        <p className="flex items-start gap-2 text-sm text-fg-secondary">
          <Icon name="handshake" className="mt-0.5 shrink-0 text-gold" />
          {say(t.grabHint, { name: target.pid, actor: current.pid }, { distance: feet(BESIDE_FEET), dc: grabDc })}
        </p>
      )}
      {panel}
      {/* Not beside the open question whether to give up */}
      {actions(
        leaving ? null : chosen !== null && chosen !== 'tear' ? act() : (finish?.(true) ?? null),
        <>
          {chosen !== null && finish?.(false)}
          {more}
        </>,
      )}
      {!wide && passing && runsNow && open.length > 0 && (
        <Dialog
          open
          title={you ? dictionary.chase.hurdle.ask : dictionary.chase.hurdle.askOther}
          closeLabel={dictionary.ui.close}
          onClose={() => setPassing(false)}
          footer={
            <>
              <Button onClick={() => setPassing(false)}>{dictionary.ui.cancel}</Button>
              <Button variant="primary" icon="dices" busy={busy === 'run'} disabled={working} onClick={() => void run()}>
                {runLabel()}
              </Button>
            </>
          }
        >
          <div className="space-y-5">{hurdles}</div>
        </Dialog>
      )}
    </>,
    <>
      {wide && hurdles}
      {wide && means}
      {aside}
    </>,
  );
}
