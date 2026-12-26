/**
 * A turn in a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4, house rule): what whoever is on turn may still do, how far it runs,
 * what its sprint costs, who runs along and whom an attack reaches. Pure;
 * whether the events count is decided by foldTrack.ts and foldGrabs.ts.
 */
import { cryptoRng, rollD20, type Rng } from '../play/dice';
import type { Hurdle, Way } from './complicationEvents';
import { hurdlesOf, pastRolls, type PastPlan } from './complications';
import type { AttackOption, RunEntry, RunEvent, SprintCost } from './events';
import { INCAPACITATING } from './fold';
import { canGrab, grabWaits, mayGrabFromRun } from './foldGrabs';
import { exhaustionPenalty, type ChaseValues } from './pursuit';
import { canMove } from './pursuitState';
import { BESIDE_FEET, distanceBetween, sprintDc, turnFeet } from './pursuitTrack';
import type { ToggleCondition } from '../play/conditions';
import type { Combatant, EncounterState, Hold, TrackRunner, TrackState } from './stateTypes';
import { numbered, roleOn, type TrackRole } from './trackView';

export interface ChaseTurn {
  item: Combatant;
  track: TrackState;
  runner: TrackRunner;
  role: TrackRole | null;
  /** Exhaustion with what the pursuit added */
  exhaustion: number;
  /** Feet of a turn without a Dash */
  feet: number;
  ran: boolean;
  /** The action of the turn is used */
  acted: boolean;
  /** Who holds it, and whom it holds */
  heldBy: Hold[];
  holding: Hold[];
  /** Pursuers: the quarries still running, the closest first; negative feet lie behind it */
  aims: { pid: string; feet: number }[];
  /** Quarries it may grab as part of the Dash it just took */
  grabs: string[];
  /** Creatures of its kind that may run along */
  mates: Combatant[];
}

const running = (track: TrackState, pid: string) => track.runners.find((runner) => runner.pid === pid && runner.out === null);

/** Null when it isn't on the track (any more) */
export function chaseTurn(state: EncounterState, pid: string): ChaseTurn | null {
  const { track } = state;
  const item = state.combatants.find((entry) => entry.pid === pid);
  const runner = track && running(track, pid);
  if (!track || !item || !runner) return null;
  const role = roleOn(state, pid);
  const exhaustion = runner.before + runner.gained;
  const quarries = role === 'pursuer' ? track.pursuits.filter((pursuit) => pursuit.pursuers.includes(pid)).flatMap((pursuit) => pursuit.quarry) : [];
  const aims = [...new Set(quarries)]
    .flatMap((quarry) => {
      const target = running(track, quarry);
      const who = state.combatants.find((entry) => entry.pid === quarry);
      return target && who && canMove(who) ? [{ pid: quarry, feet: target.position - runner.position }] : [];
    })
    .sort((a, b) => Math.abs(a.feet) - Math.abs(b.feet));
  const own = numbered(item.name);
  const mates = state.combatants.filter((other) => {
    const mate = running(track, other.pid);
    if (!own || !mate || other.pid === pid || item.kind !== 'monster' || other.kind !== 'monster' || !canMove(other) || numbered(other.name)?.stem !== own.stem || roleOn(state, other.pid) !== role) return false;
    // Whoever had its turn, has run or is held doesn't run along
    const acted = state.turns.some((turn) => turn.pid === other.pid && turn.round === state.round);
    return !acted && mate.ran !== state.round && mate.speed === runner.speed && !state.holds.some((hold) => hold.target === other.pid);
  });
  return {
    item,
    track,
    runner,
    role,
    exhaustion,
    feet: state.holds.some((hold) => hold.target === pid) ? 0 : turnFeet(runner.speed, exhaustion, item.conditions, 0),
    ran: runner.ran === state.round,
    acted: item.spent.includes('action'),
    heldBy: state.holds.filter((hold) => hold.target === pid),
    holding: state.holds.filter((hold) => hold.by === pid),
    aims,
    grabs: aims.flatMap((aim) => (mayGrabFromRun(state, pid, aim.pid) ? [aim.pid] : [])),
    mates,
  };
}

export const sprintsOf = (sprint: SprintCost | null): number => (sprint === null ? 0 : sprint === 'both' ? 2 : 1);

/** Feet of the whole run, before a push and before the quarry stops a pursuer */
export const wayOf = (turn: Pick<ChaseTurn, 'runner' | 'exhaustion' | 'item'>, sprint: SprintCost | null): number => turnFeet(turn.runner.speed, turn.exhaustion, turn.item.conditions, sprintsOf(sprint));

/** DC of the Constitution save after this sprint; null while breath is left */
export const saveAfter = (turn: Pick<ChaseTurn, 'track' | 'runner'>, sprint: SprintCost | null): number | null => {
  const sprints = sprintsOf(sprint);
  return sprints === 0 ? null : sprintDc(turn.track.rules, turn.runner.sprints + sprints, turn.runner.breath);
};

export interface RunPlan {
  sprint: SprintCost | null;
  push: boolean;
  /** The quarry a pursuer runs after: it stops beside it */
  aim: string | null;
  /** How it gets past what stands in the way; the first way when nothing is chosen */
  past?: readonly PastPlan[];
}

/**
 * The run of one combatant or of several that run together with the same
 * dice. Exhaustion lowers every roll. A pursuer never runs past its quarry
 * and pushes only when the way alone doesn't get there.
 */
export function runEvent(state: EncounterState, pids: readonly string[], plan: RunPlan, bodyOf: (item: Combatant) => ChaseValues | null | undefined, rng: Rng = cryptoRng, bonusOf: (item: Combatant, way: Way) => number = () => 0): RunEvent {
  const pushDie = plan.push && plan.sprint ? rollD20(0, 'normal', rng).rolls : null;
  let saveDie: number[] | null = null;
  const pastDice = new Map<Hurdle, number[]>();
  const runs = pids.flatMap((pid): RunEntry[] => {
    const turn = chaseTurn(state, pid);
    if (!turn) return [];
    const body = bodyOf(turn.item);
    const penalty = exhaustionPenalty(turn.exhaustion);
    const { rules } = turn.track;
    const way = wayOf(turn, plan.sprint);
    const gap = turn.aims.find((aim) => aim.pid === plan.aim)?.feet ?? Infinity;
    const push = pushDie && way > 0 && gap > way ? { mode: 'normal' as const, dice: pushDie, mod: (body?.run ?? 0) - penalty } : null;
    const pushed = push && push.dice[0] + push.mod >= rules.pushDc ? rules.pushFeet : 0;
    const feet = Math.min(way, Math.max(0, gap - pushed));
    const save = saveAfter(turn, plan.sprint) === null ? null : { mode: 'normal' as const, dice: (saveDie ??= rollD20(0, 'normal', rng).rolls), mod: (body?.conSave ?? 0) - penalty };
    const past = feet > 0 ? pastRolls(hurdlesOf(state, pid), plan.past ?? [], turn.runner, (choice) => bonusOf(turn.item, choice), pastDice, rng) : [];
    return [{ pid, feet, ...(plan.sprint ? { sprint: plan.sprint } : {}), ...(push ? { push } : {}), ...(save ? { con: save } : {}), ...(past.length > 0 ? { past } : {}) }];
  });
  return { t: 'run', round: state.round, runs };
}

/** Whether an attack gets there */
export interface Reached {
  /** Between the two */
  feet: number;
  /** Feet that are missing; 0 when it gets there */
  missing: number;
  /** Beyond the normal range, or shot at someone beside: Disadvantage */
  far: boolean;
  close: boolean;
}

/** Null when one of them isn't on the track: there everyone is as close as in any fight */
export function reachOn(state: Pick<EncounterState, 'track'>, from: string, to: string, option: Pick<AttackOption, 'reach' | 'range' | 'save' | 'effect'>): Reached | null {
  const [a, b] = state.track ? [running(state.track, from), running(state.track, to)] : [];
  if (!a || !b) return null;
  const feet = distanceBetween(a, b);
  const { reach, range } = option;
  if (reach !== undefined && feet <= Math.max(reach, BESIDE_FEET)) return { feet, missing: 0, far: false, close: false };
  // Neither is known: nothing says it falls short
  const most = Math.max(reach === undefined ? 0 : Math.max(reach, BESIDE_FEET), range?.[1] ?? 0);
  if (most === 0) return { feet, missing: 0, far: false, close: false };
  // Only attack rolls suffer from the distance
  const rolls = !option.save && !option.effect;
  return { feet, missing: Math.max(0, feet - most), far: rolls && !!range && feet > range[0] && feet <= range[1], close: rolls && !!range && feet <= BESIDE_FEET };
}

/** What a melee weapon does when thrown is a choice of its own on the track */
function splitThrown(option: AttackOption, thrownName: string): AttackOption[] {
  if (option.reach === undefined || !option.range) return [option];
  const melee = { ...option };
  delete melee.range;
  const thrown: AttackOption = { ...option, name: thrownName, ranged: true };
  delete thrown.reach;
  return [melee, thrown];
}

/** Someone an attack or a grab may aim at */
export interface ChaseTarget {
  pid: string;
  reached: Reached;
  /** A grab of the two still waits for its save */
  waits?: true;
}

/** An attack with whom it reaches from here */
export interface ChaseAttack {
  /** Stays the same while the distances change and the order with them */
  key: string;
  option: AttackOption;
  /** The option it comes from: a limited use and Multiattack go by this name */
  base: string;
  /** The other side, the closest first */
  targets: ChaseTarget[];
  /** Its limited uses are gone */
  spent: boolean;
  /** At least one is in reach, and a use is left */
  usable: boolean;
}

/** Whom someone on the track may aim at: the other side, and whoever isn't on the track stays with the fight's own panel */
export function rivals(state: EncounterState, turn: Pick<ChaseTurn, 'item' | 'track' | 'role'>): string[] {
  return turn.track.runners.filter((runner) => runner.out === null && runner.pid !== turn.item.pid && roleOn(state, runner.pid) !== turn.role && !state.combatants.find((item) => item.pid === runner.pid)?.away).map((runner) => runner.pid);
}

const targetsOf = (state: EncounterState, turn: Pick<ChaseTurn, 'item' | 'track' | 'role'>, option: Pick<AttackOption, 'reach' | 'range' | 'save' | 'effect'>): ChaseTarget[] =>
  rivals(state, turn)
    .flatMap((pid) => {
      const reached = reachOn(state, turn.item.pid, pid, option);
      return reached ? [{ pid, reached }] : [];
    })
    .sort((a, b) => a.reached.feet - b.reached.feet);

/** What a choice in the attack view belongs to: this turn of this combatant, whatever others do meanwhile */
export const choiceOf = (state: Pick<EncounterState, 'turnSeq'>, turn: Pick<ChaseTurn, 'item'>): string => `${turn.item.pid}:${state.turnSeq}`;

export const inReach = ({ reached, waits }: ChaseTarget): boolean => reached.missing === 0 && !waits;

/** Grapple and Shove from here; what the fold would drop can't be chosen */
export interface ChaseGrabs {
  targets: ChaseTarget[];
  /** Why it can't grab anybody: the condition, or `other` */
  barred: ToggleCondition | 'other' | null;
  usable: boolean;
}

export function chaseGrabs(state: EncounterState, turn: Pick<ChaseTurn, 'item' | 'track' | 'role'>): ChaseGrabs {
  const { item } = turn;
  const targets = targetsOf(state, turn, { reach: BESIDE_FEET }).map((target): ChaseTarget => (grabWaits(state, item.pid, target.pid) ? { ...target, waits: true } : target));
  const barred = canGrab(item) ? null : (item.conditions.find((condition) => INCAPACITATING.has(condition)) ?? 'other');
  return { targets, barred, usable: barred === null && targets.some(inReach) };
}

/** The closest one in reach, for an attack just chosen; whom it aimed at before stays when that works */
export const firstAim = (targets: readonly ChaseTarget[], before: string | null = null): string | null => (targets.find((target) => target.pid === before && inReach(target)) ?? targets.find(inReach))?.pid ?? null;

/** Whom the attack goes for: only the one chosen, and nobody takes its place once it is out of reach */
export const aimOf = (targets: readonly ChaseTarget[], aimed: string | null): ChaseTarget | null => targets.find((target) => target.pid === aimed && inReach(target)) ?? null;

/** What was chosen, as long as it works; nothing else takes its place */
export const chosenOf = <T extends { key: string; usable: boolean }>(strikes: readonly T[], key: string | null): T | null => strikes.find((strike) => strike.key === key && strike.usable) ?? null;

/** 0 gets there, 1 only with Disadvantage, 2 not at all */
const hindrance = ({ targets, usable }: ChaseAttack): number => (!usable ? 2 : targets.some(({ reached }) => reached.missing === 0 && !reached.far && !reached.close) ? 0 : 1);

/** Attack rolls taken as the action, thrown weapons apart; what gets there stands first, without Disadvantage before the rest */
export function chaseAttacks(state: EncounterState, turn: Pick<ChaseTurn, 'item' | 'track' | 'role'>, options: readonly AttackOption[], thrownName: (weapon: string) => string): ChaseAttack[] {
  return options
    .filter((option) => option.cost === undefined && !option.save && !option.effect)
    .flatMap((option, index, all) => {
      // Two attacks may share a name
      const twin = all.slice(0, index).filter((other) => other.name === option.name).length;
      return splitThrown(option, thrownName(option.name)).map((part, half) => ({ key: `${option.name}#${twin}.${half}`, option: part, base: option.name }));
    })
    .map(({ key, option, base }) => {
      const targets = targetsOf(state, turn, option);
      const spent = turn.item.resources.some((resource) => resource.name === base && resource.spent >= resource.max);
      return { key, option, base, targets, spent, usable: !spent && targets.some(inReach) };
    })
    .sort((a, b) => hindrance(a) - hindrance(b));
}

/** Attacks, grabs and shoves of the running turn that count against the attacks of one action */
export const strikesTaken = (state: EncounterState, pid: string): number =>
  state.attacks.filter((record) => record.pid === pid && record.seq > state.turnSeq && record.kind === 'attack' && !record.withdrawn).length + state.grabs.filter((grab) => grab.pid === pid && grab.seq > state.turnSeq && !grab.run && grab.outcome !== 'void').length;
