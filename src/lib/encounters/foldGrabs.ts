/**
 * Grapple and Shove in the state of an encounter (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4; SRD 5.2.1, Unarmed Strike and Grappling): who grabs whom, the save that
 * answers it, tearing loose and what ends a hold. In every fight; on the
 * track of a pursuit only from beside the target. A grab that doesn't fit
 * changes nothing (`[EVT-1]`). Changes the fold it is given.
 */
import { naturalOf, type AttackMode, type BreakEvent, type GrabAbility, type GrabEvent } from './events';
import { find, findEver, INCAPACITATING, setCondition, type Fold } from './fold';
import { canMove } from './pursuitState';
import { BESIDE_FEET, grabSaveMode, isWithin, mayGrab as mayGrabRunning } from './pursuitTrack';
import type { Combatant, EncounterState, GrabRecord, Hold } from './stateTypes';

const runnerOf = (state: EncounterState, pid: string) => state.track?.runners.find((runner) => runner.pid === pid && runner.out === null);

/** Whether two on the track stand beside each other; whoever isn't on it is as close as in any fight */
function beside(state: EncounterState, a: string, b: string): boolean {
  const [one, other] = [runnerOf(state, a), runnerOf(state, b)];
  return !one || !other || isWithin(one, other, BESIDE_FEET);
}

const able = (item: Combatant | undefined): item is Combatant => !!item && canMove(item) && !item.away && !item.gaveUp && !item.conditions.some((condition) => INCAPACITATING.has(condition));

/** Pursuers of a quarry that still run */
const huntersOf = (state: EncounterState, target: string) =>
  (state.track?.pursuits ?? []).filter((pursuit) => pursuit.quarry.includes(target)).flatMap((pursuit) => pursuit.pursuers.flatMap((pid) => runnerOf(state, pid) ?? []));

/** Whether whoever just ran may grab as part of its Dash: once a round, beside its own quarry */
export function mayGrabFromRun(state: EncounterState, pid: string, target: string): boolean {
  const { track } = state;
  const [runner, quarry] = [runnerOf(state, pid), runnerOf(state, target)];
  if (!track || !runner || !quarry || !huntersOf(state, target).includes(runner)) return false;
  const run = track.runs.findLast((entry) => entry.pid === pid);
  if (state.grabs.some((grab) => grab.run && grab.pid === pid && grab.round === state.round)) return false;
  return mayGrabRunning(track.rules, run?.round === state.round && run.sprint !== null, runner, quarry);
}

/** Whether it can grab at all, whoever the target is */
export const canGrab = (item: Combatant): boolean => able(item);

/** A grab or shove of these two still waits for its save: no second one until then */
export const grabWaits = (state: Pick<EncounterState, 'grabs'>, pid: string, target: string): boolean => state.grabs.some((grab) => grab.pid === pid && grab.target === target && grab.outcome === 'pending');

export function mayGrab(fold: Fold, event: GrabEvent): boolean {
  const { state } = fold;
  const target = find(fold, event.target);
  if (!able(find(fold, event.pid)) || !target || target.away) return false;
  if (grabWaits(state, event.pid, event.target)) return false;
  return event.run ? mayGrabFromRun(state, event.pid, event.target) : beside(state, event.pid, event.target);
}

export const grabOwed = (state: EncounterState, seq: number, target: string): GrabRecord | undefined => state.grabs.find((grab) => grab.seq === seq && grab.target === target && grab.outcome === 'pending');

export function mayBreak(fold: Fold, event: BreakEvent): boolean {
  // One action a turn, also when two devices send it
  const since = fold.state.turns.findLast((turn) => turn.pid === event.pid)?.seq ?? 0;
  if (fold.state.breaks.some((record) => record.pid === event.pid && record.seq > since)) return false;
  return able(find(fold, event.pid)) && fold.state.holds.some((hold) => hold.target === event.pid && hold.by === event.by);
}

export function applyGrab(fold: Fold, event: GrabEvent, seq: number): void {
  const { state } = fold;
  const quarry = runnerOf(state, event.target);
  // In full run the quarry saves with Advantage, unless a second pursuer is beside it
  const mode: AttackMode = event.run && quarry ? grabSaveMode(quarry, huntersOf(state, event.target)) : 'normal';
  state.grabs.push({ seq, pid: event.pid, target: event.target, way: event.way, dc: event.dc, run: event.run === true, mode, round: state.round, save: null, outcome: 'pending', laid: null, grappledBefore: false, replaced: null });
}

/** The target's save: below the DC the grab takes effect at once */
export function answerGrab(fold: Fold, grab: GrabRecord, event: { mode: AttackMode; dice: number[]; mod: number; ability: GrabAbility }, seq: number): void {
  const { state } = fold;
  const natural = naturalOf(event.mode, event.dice);
  grab.save = { ability: event.ability, natural, total: natural + event.mod };
  grab.outcome = grab.save.total < grab.dc ? 'success' : 'resisted';
  const target = find(fold, grab.target);
  if (grab.outcome === 'resisted' || !target) return;
  if (grab.way === 'prone' && !target.conditions.includes('prone')) {
    setCondition(fold, target, 'prone', true, seq);
    grab.laid = seq;
  }
  if (grab.way !== 'hold') return;
  grab.grappledBefore = target.conditions.includes('grappled') && !state.holds.some((hold) => hold.target === grab.target);
  grab.replaced = state.holds.find((hold) => hold.by === grab.pid && hold.target === grab.target) ?? null;
  state.holds = [...state.holds.filter((hold) => hold.by !== grab.pid || hold.target !== grab.target), { seq, grab: grab.seq, by: grab.pid, target: grab.target, dc: grab.dc, round: state.round }];
  if (!target.conditions.includes('grappled')) setCondition(fold, target, 'grappled', true, seq);
}

export function applyBreak(fold: Fold, event: BreakEvent, seq: number): void {
  const { state } = fold;
  const hold = state.holds.find((entry) => entry.target === event.pid && entry.by === event.by);
  if (!hold) return;
  const total = naturalOf(event.mode, event.dice) + event.mod;
  const success = total >= hold.dc;
  state.breaks.push({ seq, pid: event.pid, by: event.by, dc: hold.dc, total, success });
  if (success) release(fold, (entry) => entry === hold, seq);
}

/** Ends holds; whoever is held by nobody any more is no longer Grappled */
export function release(fold: Fold, ends: (hold: Hold) => boolean, seq: number): void {
  const { state } = fold;
  const ended = state.holds.filter(ends);
  if (ended.length === 0) return;
  state.holds = state.holds.filter((hold) => !ended.includes(hold));
  for (const pid of new Set(ended.map((hold) => hold.target))) {
    const target = find(fold, pid);
    if (target?.conditions.includes('grappled') && !state.holds.some((hold) => hold.target === pid)) setCondition(fold, target, 'grappled', false, seq);
  }
}

/** A grab its author took back (S1): only what it changed itself ends, so an earlier hold and whoever already lay prone stay as they were */
export function withdrawGrab(fold: Fold, grab: GrabRecord, seq: number): void {
  const { state } = fold;
  const target = findEver(fold, grab.target);
  // Whoever stood up since and fell again lies there for another reason
  const fell = state.conditionMarks.findLast((mark) => mark.pid === grab.target && mark.condition === 'prone');
  if (grab.laid !== null && fell?.seq === grab.laid && target?.conditions.includes('prone')) setCondition(fold, target, 'prone', false, seq);
  grab.outcome = 'void';
  const { replaced } = grab;
  const before = replaced && state.grabs.some((other) => other.seq === replaced.grab && other.outcome === 'success') ? [replaced] : [];
  if (before.length > 0 || grab.grappledBefore) state.holds = state.holds.flatMap((hold) => (hold.grab === grab.seq ? before : [hold]));
  else release(fold, (hold) => hold.grab === grab.seq, seq);
}

/**
 * After every event: a hold ends when whoever holds is gone, down or
 * Incapacitated, when the two are more than 5 feet apart, or when the target
 * is no longer Grappled; an open grab ends with either of them. The end of
 * the encounter ends every hold, so no sheet stays Grappled by nobody.
 */
export function settleHolds(fold: Fold, seq: number): void {
  const { state } = fold;
  if (state.grabs.length === 0) return;
  for (const grab of state.grabs) {
    if (grab.outcome === 'pending' && (!find(fold, grab.pid) || !find(fold, grab.target))) grab.outcome = 'void';
  }
  release(
    fold,
    (hold) => {
      const target = find(fold, hold.target);
      return state.ended || !target || target.away || !target.conditions.includes('grappled') || !able(find(fold, hold.by)) || !beside(state, hold.by, hold.target);
    },
    seq,
  );
}
