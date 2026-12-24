/**
 * Pursuits on the distance track in the state of an encounter (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 2, house rule): who hunts whom, runs with their push and save, Exhaustion.
 * A run counts only when it fits Speed, conditions, breath and round, so a
 * forged distance changes nothing (`[EVT-1]`). The rules stand in
 * pursuitTrack.ts. Changes the fold it is given.
 */
import { naturalOf, PURSUITS_MAX, type PursuitEvent, type RunEntry, type RunEvent } from './events';
import { find, owe, spend, type Fold } from './fold';
import { canMove } from './pursuitState';
import { isBreathless, runGain, sprintDc, turnFeet } from './pursuitTrack';
import type { TrackRunner, TrackState } from './stateTypes';

const runnerOf = (track: TrackState, pid: string): TrackRunner | undefined => track.runners.find((runner) => runner.pid === pid);

const sprintsOf = (run: RunEntry): number => (run.sprint === undefined ? 0 : run.sprint === 'both' ? 2 : 1);

const totalOf = ({ mode, dice, mod }: NonNullable<RunEntry['push']>): number => naturalOf(mode, dice) + mod;

/** Everyone named takes part in the fight and has a place on the track */
export function mayStartPursuit(fold: Fold, event: PursuitEvent): boolean {
  const { track } = fold.state;
  const placed = new Set([...(track?.runners ?? []), ...event.runners].map((runner) => runner.pid));
  if (![...event.quarry, ...event.pursuers].every((pid) => placed.has(pid) && find(fold, pid))) return false;
  if (!event.runners.every((runner) => find(fold, runner.pid))) return false;
  return !track || track.pursuits.some((pursuit) => pursuit.id === event.id) || track.pursuits.length < PURSUITS_MAX;
}

export function mayRun(fold: Fold, event: RunEvent): boolean {
  const { state } = fold;
  const { track } = state;
  if (!track || state.turn === null || event.round !== state.round) return false;
  return event.runs.every((run) => {
    const runner = runnerOf(track, run.pid);
    const item = find(fold, run.pid);
    if (!runner || !item || runner.out !== null || runner.ran === state.round || !canMove(item)) return false;
    if (!track.pursuits.some((pursuit) => pursuit.quarry.includes(run.pid) || pursuit.pursuers.includes(run.pid))) return false;
    const sprints = sprintsOf(run);
    const limit = turnFeet(runner.speed, runner.before + runner.gained, item.conditions, sprints);
    // Whoever can't move can't sprint or push either
    if (run.feet > limit || (sprints > 0 && limit === 0)) return false;
    const due = sprints > 0 && sprintDc(track.rules, runner.sprints + sprints, runner.breath) !== null;
    return due === (run.con !== undefined);
  });
}

/** Changes the track; `applies` has checked the event */
export function applyTrack(fold: Fold, event: PursuitEvent | RunEvent, seq: number): void {
  const { state } = fold;
  if (event.t === 'pursuit') {
    // The distance track replaces a pursuit on the older lead track
    state.pursuit = null;
    const track = (state.track ??= { rules: event.rules, since: Math.max(1, state.round), runners: [], pursuits: [], runs: [], surroundings: null });
    track.surroundings = event.surroundings ?? null;
    for (const { pid, at, speed, breath, exhaustion } of event.runners) {
      // Whoever is on the track keeps its place and its breath
      if (!runnerOf(track, pid)) track.runners.push({ pid, position: at, speed, breath, sprints: 0, before: exhaustion ?? 0, gained: 0, ran: 0, out: null });
    }
    const { id, quarry, pursuers } = event;
    const known = track.pursuits.find((pursuit) => pursuit.id === id);
    if (known) Object.assign(known, { quarry, pursuers });
    else track.pursuits.push({ id, quarry, pursuers });
    return;
  }
  const { track } = state;
  if (!track) return;
  for (const run of event.runs) {
    const runner = runnerOf(track, run.pid);
    if (runner) applyRun(fold, track, runner, run, seq);
  }
}

function applyRun(fold: Fold, track: TrackState, runner: TrackRunner, run: RunEntry, seq: number): void {
  const { state } = fold;
  const { rules } = track;
  const push = run.push ? { total: totalOf(run.push), dc: rules.pushDc, success: totalOf(run.push) >= rules.pushDc } : null;
  const feet = runGain(run.feet, push?.success ? rules.pushFeet : 0);
  runner.position += feet;
  runner.ran = state.round;
  runner.sprints += sprintsOf(run);
  const item = find(fold, run.pid);
  // Creatures of a DM role may run together, so the cost doesn't follow from whose turn it is
  if (item && (run.sprint === 'action' || run.sprint === 'both') && !item.spent.includes('action')) item.spent.push('action');
  if (run.sprint === 'bonus' || run.sprint === 'both') spend(fold, run.pid, 'bonus');
  const dc = sprintDc(rules, runner.sprints, runner.breath);
  const strain = run.con && dc !== null ? { total: totalOf(run.con), dc, failed: totalOf(run.con) < dc } : null;
  if (strain?.failed) {
    runner.gained++;
    if (item?.kind === 'pc') owe(fold, item, seq, { change: 'exhaustion', chased: true });
    if (item?.kind === 'npc') state.npcEffects.push({ seq, pid: run.pid, change: 'exhaustion', chased: true });
    if (isBreathless(rules, runner.speed, runner.before + runner.gained)) runner.out = state.round;
  }
  track.runs.push({ seq, pid: run.pid, round: state.round, feet, sprint: run.sprint ?? null, push, strain });
}
