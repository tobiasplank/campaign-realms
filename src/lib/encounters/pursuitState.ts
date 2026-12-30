/**
 * Sides of a pursuit (phase E6, house rule) as the state of an encounter has
 * them (split from state.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9). Pure.
 */
import { frontRunner, mayEscape, nearestDistance } from './pursuitTrack';
import type { ChaseOffEvent, RunnerFate } from './events';
import type { ChaseEnd, Combatant, EncounterState, TrackPursuit, TrackRunner, TrackState } from './stateTypes';

/** Whether a combatant can still move (pursuits): not defeated, dying or dead */
export const canMove = (item: Combatant) => {
  if (item.kind !== 'pc') return item.health !== 'defeated';
  // Every reader applies the events by the report, so views ask by it, too
  const pc = item.booked === undefined ? item.pc : item.booked;
  return !(pc && (pc.dying || pc.dead));
};

/** A combatant's part in the pursuit: fleeing, pursuing or none (neutral, down, no pursuit) */
export function pursuitSide(state: EncounterState, item: Combatant): 'quarry' | 'pursuer' | null {
  if (!state.pursuit || !canMove(item)) return null;
  const { camp } = item;
  if (camp === 'neutral') return null;
  const quarryCamp = state.pursuit.quarry === 'players' ? 'friend' : 'foe';
  return camp === quarryCamp ? 'quarry' : 'pursuer';
}

/** Where a pursuit on the distance track stands (plan 20261221/05, phase 2) */
export interface PursuitStanding {
  /** Round of the pursuit, from 1 */
  round: number;
  /** Quarries still running, with the feet to their closest pursuer and whether they may try to slip away at the end of the round */
  quarry: { runner: TrackRunner; nearest: number | null; mayEscape: boolean }[];
  pursuers: TrackRunner[];
  /** The pursuer closest to a quarry */
  front: TrackRunner | null;
}

/** Whoever left the fight, is down or out of breath no longer counts */
export function pursuitStanding(state: EncounterState, { quarry, pursuers }: TrackPursuit): PursuitStanding | null {
  const { track } = state;
  if (!track) return null;
  const running = (pids: readonly string[]) =>
    track.runners.filter((runner) => {
      const item = state.combatants.find((entry) => entry.pid === runner.pid);
      return pids.includes(runner.pid) && runner.out === null && !!item && canMove(item);
    });
  const round = Math.max(1, state.round - track.since + 1);
  const hunters = running(pursuers);
  const hunted = running(quarry);
  return {
    round,
    quarry: hunted.map((runner) => {
      const nearest = nearestDistance(runner, hunters);
      const held = state.holds.some((hold) => hold.target === runner.pid);
      return { runner, nearest, mayEscape: !held && mayEscape(track.rules, round, nearest) };
    }),
    pursuers: hunters,
    front: frontRunner(hunted, hunters),
  };
}

/** Quarries that may try to get away at the end of this round if a DM role says they are out of sight; whoever nobody hunts needs no roll */
export function escapeCandidates(state: EncounterState): string[] {
  const standings = (state.track?.pursuits ?? []).flatMap((pursuit) => pursuitStanding(state, pursuit) ?? []);
  const hunted = standings.filter((standing) => standing.pursuers.length > 0).flatMap((standing) => standing.quarry);
  return [...new Set(hunted.flatMap(({ runner, mayEscape: may }) => (may ? [runner.pid] : [])))];
}

/** Whose side no longer runs, so the pursuit has nothing left to decide; null while it goes on */
export function trackDecided(state: EncounterState): 'quarry' | 'pursuers' | null {
  const standings = (state.track?.pursuits ?? []).flatMap((pursuit) => pursuitStanding(state, pursuit) ?? []);
  if (standings.length === 0 || standings.some((standing) => standing.quarry.length > 0 && standing.pursuers.length > 0)) return null;
  return standings.some((standing) => standing.quarry.length > 0) ? 'pursuers' : 'quarry';
}

/** How it stands for a quarry when the pursuit ends now: whoever nobody hunts any more got away, whoever is held or down among its hunters is caught */
export function quarryFate(state: EncounterState, pid: string): RunnerFate | null {
  const { track } = state;
  const runner = track?.runners.find((entry) => entry.pid === pid);
  if (!track || !runner) return null;
  if (runner.fate) return runner.fate;
  const hunted = track.pursuits.some((pursuit) => pursuit.quarry.includes(pid) && (pursuitStanding(state, pursuit)?.pursuers.length ?? 0) > 0);
  const item = state.combatants.find((entry) => entry.pid === pid);
  if (!hunted) return item && canMove(item) ? 'escaped' : null;
  return state.holds.some((hold) => hold.target === pid) || (item && !canMove(item)) ? 'caught' : null;
}

/** What a DM role picks for a quarry when it ends the pursuit; `open`: it fights on */
export type EndChoice = Extract<RunnerFate, 'escaped' | 'caught'> | 'open';

/**
 * The event that ends the pursuit: what the DM role picked, and how it stands
 * for whoever has no stored end. A stored end is never repeated, and an open
 * one is named only when it was picked: another window may have entered an end
 * this one doesn't show yet, and `endTrack` lets the event win over it.
 */
export function chaseEnding(state: EncounterState, chosen: ReadonlyMap<string, EndChoice> = new Map()): ChaseOffEvent {
  const { track } = state;
  const fates = (track?.runners ?? []).flatMap(({ pid, fate: stored }) => {
    if (!track?.pursuits.some((pursuit) => pursuit.quarry.includes(pid))) return [];
    const picked = chosen.get(pid);
    if (picked) return [{ pid, fate: picked }];
    const fate = stored ? null : quarryFate(state, pid);
    return fate === 'escaped' || fate === 'caught' ? [{ pid, fate }] : [];
  });
  return { t: 'chaseoff', ...(fates.length > 0 ? { fates } : {}) };
}

/** Characters whose flight ended with their capture; not the opponents the party caught */
export function caughtCharacters({ track, combatants }: EncounterState): Combatant[] {
  const caught = track?.runners.filter((runner) => runner.fate === 'caught' && track.pursuits.some((pursuit) => pursuit.quarry.includes(runner.pid))).map((runner) => runner.pid) ?? [];
  return combatants.filter((item) => item.kind === 'pc' && caught.includes(item.pid));
}

/** Everyone who hunts this quarry, in all pursuits it is part of */
export const huntersOf = (track: Pick<TrackState, 'pursuits'>, pid: string): string[] => [...new Set(track.pursuits.filter((pursuit) => pursuit.quarry.includes(pid)).flatMap((pursuit) => pursuit.pursuers))];

/** The pursuit as it would end now, for everyone on the track */
export function trackEnds(state: EncounterState): ChaseEnd[] {
  const { track } = state;
  if (!track) return [];
  return track.runners.flatMap((runner) => {
    const quarry = track.pursuits.some((pursuit) => pursuit.quarry.includes(runner.pid));
    // Creatures at the side of the way take no part
    if (!quarry && !track.pursuits.some((pursuit) => pursuit.pursuers.includes(runner.pid))) return [];
    const fate = quarry ? quarryFate(state, runner.pid) : runner.fate;
    const round = Math.max(1, runner.out ?? state.round);
    return [{ pid: runner.pid, side: quarry ? ('quarry' as const) : ('pursuer' as const), fate, ...(fate ? { round } : {}) }];
  });
}

/** How the pursuits on the distance track ended for everyone who didn't fight on: the last one counts */
export function chaseEnds({ chaseMarks }: Pick<EncounterState, 'chaseMarks'>): Map<string, ChaseEnd> {
  const ends = new Map<string, ChaseEnd>();
  for (const mark of chaseMarks) {
    if (mark.kind === 'end') {
      for (const runner of mark.runners) ends.set(runner.pid, runner);
      for (const pid of mark.fights ?? []) ends.delete(pid);
    } else if (mark.kind === 'back') ends.delete(mark.pid);
  }
  return ends;
}
