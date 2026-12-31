/**
 * Pursuits on the distance track in the state of an encounter (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 2, house rule): who hunts whom, runs with their push and save, Exhaustion.
 * A run counts only when it fits Speed, conditions, breath and round, so a
 * forged distance changes nothing (`[EVT-1]`). The rules stand in
 * pursuitTrack.ts. Changes the fold it is given.
 */
import { naturalOf, PURSUITS_MAX, type ChaseOffEvent, type PlaceEvent, type PublicEvent, type PursuitEvent, type RunEntry, type RunEvent, type RunnerFate } from './events';
import { arrive, place } from './foldArrivals';
import { applyPast, pastFits } from './foldComplications';
import { find, owe, setCondition, spend, startTurn, type Fold } from './fold';
import { canMove, huntersOf } from './pursuitState';
import { isBreathless, nearestDistance, runGain, sprintDc, turnFeet } from './pursuitTrack';
import type { RunRecord, TrackRunner, TrackState } from './stateTypes';
import { heldTooLong } from './turns';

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
  if (!track || track.closing || state.turn === null || event.round !== state.round) return false;
  return event.runs.every((run) => {
    const runner = runnerOf(track, run.pid);
    const item = find(fold, run.pid);
    if (!runner || !item || runner.out !== null || runner.ran === state.round || !canMove(item)) return false;
    if (!track.pursuits.some((pursuit) => pursuit.quarry.includes(run.pid) || pursuit.pursuers.includes(run.pid))) return false;
    if (run.feet > 0 && state.holds.some((hold) => hold.target === run.pid)) return false;
    const sprints = sprintsOf(run);
    const limit = turnFeet(runner.speed, runner.before + runner.gained, item.conditions, sprints);
    // Whoever can't move can't sprint or push either
    if (run.feet > limit || (sprints > 0 && limit === 0)) return false;
    const due = sprints > 0 && sprintDc(track.rules, runner.sprints + sprints, runner.breath) !== null;
    return due === (run.con !== undefined) && pastFits(fold, run);
  });
}

/** Changes the track; `applies` has checked the event */
export function applyTrack(fold: Fold, event: PursuitEvent | RunEvent, seq: number): void {
  const { state } = fold;
  if (event.t === 'pursuit') {
    // The distance track replaces a pursuit on the older lead track
    state.pursuit = null;
    const track = (state.track ??= { rules: event.rules, since: Math.max(1, state.round), runners: [], pursuits: [], runs: [], surroundings: null, closing: null, complication: null, used: [], thrown: [] });
    track.surroundings = event.surroundings ?? null;
    for (const { pid, at, speed, breath, exhaustion } of event.runners) {
      // Whoever is on the track keeps its place and its breath
      if (!runnerOf(track, pid)) track.runners.push({ pid, position: at, speed, breath, sprints: 0, before: exhaustion ?? 0, gained: 0, ran: 0, led: 0, out: null, fate: null });
      const item = find(fold, pid);
      if (item) place(fold, item, false);
    }
    const { id, quarry, pursuers } = event;
    const known = track.pursuits.find((pursuit) => pursuit.id === id);
    if (known) Object.assign(known, { quarry, pursuers });
    else {
      track.pursuits.push({ id, quarry, pursuers });
      const placed = (pids: readonly string[]) => track.runners.filter((runner) => pids.includes(runner.pid));
      const hunters = placed(pursuers);
      state.chaseMarks.push({ seq, kind: 'start', quarry, pursuers, nearest: Math.min(...placed(quarry).map((runner) => nearestDistance(runner, hunters) ?? 0)) });
    }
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
  const way = runGain(run.feet, push?.success ? rules.pushFeet : 0);
  const past = applyPast(fold, run, way, seq);
  const feet = runGain(way, 0, past.lost);
  const from = runner.position;
  runner.position += feet;
  runner.ran = state.round;
  // Creatures that run together have had their turn with it
  if (state.turn !== run.pid && !state.turns.some((turn) => turn.pid === run.pid && turn.round === state.round)) {
    runner.led = state.round;
    const led = find(fold, run.pid);
    if (led) Object.assign(led, { spent: [], dodging: false });
  }
  runner.sprints += sprintsOf(run);
  const item = find(fold, run.pid);
  // Standing up was part of the way
  if (item && feet > 0 && item.conditions.includes('prone')) setCondition(fold, item, 'prone', false, seq);
  // Creatures of a DM role may run together, so the cost doesn't follow from whose turn it is
  if (item && (run.sprint === 'action' || run.sprint === 'both') && !item.spent.includes('action')) item.spent.push('action');
  if (run.sprint === 'bonus' || run.sprint === 'both') spend(fold, run.pid, 'bonus');
  const dc = sprintDc(rules, runner.sprints, runner.breath);
  let tired = false;
  const strain = run.con && dc !== null ? { total: totalOf(run.con), dc, failed: totalOf(run.con) < dc } : null;
  if (strain?.failed) {
    runner.gained++;
    if (item?.kind === 'pc') owe(fold, item, seq, { change: 'exhaustion', chased: true });
    if (item?.kind === 'npc') state.npcEffects.push({ seq, pid: run.pid, change: 'exhaustion', chased: true });
    if (isBreathless(rules, runner.speed, runner.before + runner.gained)) tired = true;
  }
  const record: RunRecord = { seq, pid: run.pid, round: state.round, feet, sprint: run.sprint ?? null, push, strain, from, past: past.records, lost: past.lost };
  track.runs.push(record);
  state.chaseMarks.push({ seq, kind: 'run', run: record });
  if (tired) leaveRun(fold, runner, 'breathless', seq);
}

export function leaveRun(fold: Fold, runner: TrackRunner, fate: RunnerFate, seq: number): void {
  runner.out = fold.state.round;
  runner.fate = fate;
  fold.state.chaseMarks.push({ seq, kind: 'fate', pid: runner.pid, fate });
}

/** A new round begins: the closing step is over, quarries held since the round before are caught */
function closeRound(fold: Fold, seq: number): void {
  const { state } = fold;
  for (const pid of heldTooLong(state)) {
    const runner = state.track && runnerOf(state.track, pid);
    if (runner) leaveRun(fold, runner, 'caught', seq);
  }
  if (state.track) state.track.closing = null;
}

/** The round a turn begins in, maybe a new one: whoever comes with it is there */
export function enterRound(fold: Fold, round: number, seq: number): void {
  if (round > fold.state.round) closeRound(fold, seq);
  fold.state.round = round;
  arrive(fold, seq);
}

/** Someone's turn begins, maybe with a new round */
export function beginTurn(fold: Fold, { pid, round }: { pid: string; round: number }, seq: number): void {
  const { state } = fold;
  state.turn = pid;
  state.turnSeq = seq;
  enterRound(fold, round, seq);
  startTurn(fold, pid, seq);
}

/** Someone on the track gives up its run: a quarry is caught, a pursuer turns back. False when it doesn't run */
export function giveUpRun(fold: Fold, pid: string, seq: number): boolean {
  const { track } = fold.state;
  const runner = track && runnerOf(track, pid);
  if (!track || !runner || runner.out !== null) return false;
  leaveRun(fold, runner, track.pursuits.some((pursuit) => pursuit.quarry.includes(pid)) ? 'caught' : 'stopped', seq);
  return true;
}

/** Giving up the run counts once, so a second device never gives up the fight with it */
export function mayGiveUp(fold: Fold, event: Extract<PublicEvent, { t: 'giveup' }>): boolean {
  const runner = fold.state.track && runnerOf(fold.state.track, event.pid);
  return !event.on || (!runner && !event.run) || runner?.out === null;
}

/** Whoever leaves the fight leaves the track too */
export function leaveTrack(fold: Fold, pid: string): void {
  const { track } = fold.state;
  if (!track) return;
  track.runners = track.runners.filter((runner) => runner.pid !== pid);
  for (const pursuit of track.pursuits) {
    pursuit.quarry = pursuit.quarry.filter((other) => other !== pid);
    pursuit.pursuers = pursuit.pursuers.filter((other) => other !== pid);
  }
  if (track.closing) track.closing.tries = track.closing.tries.filter((entry) => entry.pid !== pid);
}

export const mayPlace = (fold: Fold, event: PlaceEvent): boolean => {
  const { track } = fold.state;
  return !!track && event.places.every((place) => runnerOf(track, place.pid));
};

/** What DM roles change by hand */
export function applyPlaces(fold: Fold, event: PlaceEvent, seq: number): void {
  const { state } = fold;
  const { track } = state;
  if (!track) return;
  for (const { pid, at, fate, role } of event.places) {
    const runner = runnerOf(track, pid);
    if (!runner) continue;
    const feet = at === undefined ? 0 : at - runner.position;
    runner.position += feet;
    if (fate === 'running') Object.assign(runner, { out: null, fate: null });
    else if (fate && fate !== 'gone') Object.assign(runner, { out: state.round, fate });
    if (role) {
      for (const pursuit of track.pursuits.filter((entry) => entry.quarry.includes(pid) || entry.pursuers.includes(pid))) {
        const others = (pids: readonly string[]) => pids.filter((other) => other !== pid);
        pursuit.quarry = [...others(pursuit.quarry), ...(role === 'quarry' ? [pid] : [])];
        pursuit.pursuers = [...others(pursuit.pursuers), ...(role === 'pursuer' ? [pid] : [])];
      }
    }
    if (fate === 'gone') leaveTrack(fold, pid);
    state.chaseMarks.push({ seq, kind: 'place', pid, feet, ...(fate ? { fate } : {}), ...(role ? { role } : {}) });
  }
}

/** The pursuit is over: whoever escaped is away from the fight */
export function endTrack(fold: Fold, event: ChaseOffEvent, seq: number): void {
  const { state } = fold;
  const { track } = state;
  if (!track) return;
  const chosen = new Map((event.fates ?? []).map(({ pid, fate }) => [pid, fate]));
  const runners = track.runners.flatMap((runner) => {
    const side = track.pursuits.some((pursuit) => pursuit.quarry.includes(runner.pid)) ? ('quarry' as const) : track.pursuits.some((pursuit) => pursuit.pursuers.includes(runner.pid)) ? ('pursuer' as const) : null;
    const choice = chosen.get(runner.pid);
    const fate = choice === undefined || choice === 'open' ? runner.fate : choice;
    // Someone already out keeps its round, the others end now
    const round = fate === null ? undefined : Math.max(1, fate === runner.fate && runner.out !== null ? runner.out : state.round);
    // Fights on: no end of a flight
    return side && choice !== 'open' ? [{ pid: runner.pid, side, fate, ...(round !== undefined ? { round } : {}), ...(side === 'quarry' && fate === 'caught' ? { by: huntersOf(track, runner.pid) } : {}) }] : [];
  });
  for (const { pid } of runners.filter((entry) => entry.fate === 'escaped')) {
    const item = find(fold, pid);
    if (item) place(fold, item, true);
  }
  const fights = track.runners.flatMap(({ pid }) => (chosen.get(pid) === 'open' ? [pid] : []));
  state.chaseMarks.push({ seq, kind: 'end', rounds: Math.max(1, state.round - track.since + 1), round: Math.max(1, state.round), runners, ...(fights.length > 0 ? { fights } : {}) });
  state.track = null;
}
