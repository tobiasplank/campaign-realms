/**
 * Setting up a pursuit on the distance track (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 3): who flees and who pursues at first, what each body brings, whether one
 * side is much faster and the event that starts it all. Pure; the dialog of
 * DM roles changes the roles and distances before it sends the event.
 */
import type { PlaceEntry, PursuitEvent, RunnerEntry, Surroundings } from './events';
import type { ChaseValues, PursuitQuarry } from './pursuit';
import { roundRules, type PursuitRules } from './pursuitRules';
import { canMove } from './pursuitState';
import { freeSprints, turnFeet } from './pursuitTrack';
import type { Combatant, EncounterState } from './stateTypes';
import { roleOn, type TrackRole } from './trackView';

export const PURSUIT_ROLES = ['quarry', 'pursuer', 'out'] as const;
export type PursuitRole = (typeof PURSUIT_ROLES)[number];

/** Feet more per turn from which one side is much faster (plan section 4) */
export const MUCH_FASTER_FEET = 10;

/** Values of an ordinary creature, where a stat block or sheet can't be read */
const UNKNOWN_BODY = { speed: 30, breath: { proficiency: 2, con: 0 } };

/** What a combatant brings to the track */
export interface RunnerBody {
  /** Speed without Exhaustion */
  speed: number;
  /** Free sprints */
  breath: number;
  exhaustion: number;
  /** Feet in a turn without a Dash, after Exhaustion and conditions */
  feet: number;
}

/**
 * Who flees and who pursues before a DM role changes it: a pursuit that runs
 * keeps its roles; otherwise the players' side flees from its opponents,
 * except characters who want to fight while others want to flee. Neutral and
 * defeated combatants stay out, and so does whoever is not in the fight yet or
 * any more, until a DM role takes them along. `planned`: who flees in a prepared pursuit.
 */
export function defaultRoles(state: Pick<EncounterState, 'combatants' | 'track'>, planned: PursuitQuarry = 'players'): Map<string, PursuitRole> {
  const running = state.track?.pursuits[0];
  const anyFlees = state.combatants.some((item) => item.wish === 'flee' && !item.away);
  const role = (item: Combatant): PursuitRole => {
    if (!canMove(item) || item.camp === 'neutral') return 'out';
    if (running) return running.quarry.includes(item.pid) ? 'quarry' : running.pursuers.includes(item.pid) ? 'pursuer' : 'out';
    if (item.away) return 'out';
    if (planned === 'opponents') return item.camp === 'foe' ? 'quarry' : 'pursuer';
    if (item.camp === 'foe') return 'pursuer';
    return anyFlees && item.wish === 'fight' ? 'out' : 'quarry';
  };
  return new Map(state.combatants.map((item) => [item.pid, role(item)]));
}

/** `exhaustion`: the level before the pursuit, from the sheet of a character */
export function runnerBody(item: Pick<Combatant, 'conditions'>, chase: ChaseValues | null | undefined, rules: Pick<PursuitRules, 'sprintBase'>, exhaustion = chase?.exhaustion ?? 0): RunnerBody {
  const speed = chase?.speed ?? UNKNOWN_BODY.speed;
  return { speed, breath: freeSprints(rules, chase?.breath ?? UNKNOWN_BODY.breath), exhaustion, feet: turnFeet(speed, exhaustion, item.conditions, 0) };
}

export interface PursuitPlan {
  id: string;
  roles: ReadonlyMap<string, PursuitRole>;
  /** Feet between each pursuer and the quarry */
  distances: ReadonlyMap<string, number>;
  bodies: ReadonlyMap<string, RunnerBody>;
  rules: PursuitRules;
  surroundings: Surroundings | null;
}

const withRole = (roles: ReadonlyMap<string, PursuitRole>, wanted: PursuitRole): string[] => [...roles].filter(([, role]) => role === wanted).map(([pid]) => pid);

const mostFeet = (pids: readonly string[], bodies: PursuitPlan['bodies']) => pids.reduce<{ pid: string; feet: number } | null>((best, pid) => {
  const feet = bodies.get(pid)?.feet ?? UNKNOWN_BODY.speed;
  return !best || feet > best.feet ? { pid, feet } : best;
}, null);

/** The side that is much faster, by its fastest member and the one of the other side; null when they are close */
export function speedGap({ roles, bodies }: Pick<PursuitPlan, 'roles' | 'bodies'>): { faster: 'quarry' | 'pursuer'; quarry: string; pursuer: string } | null {
  // Every quarry counts: the slowest one is caught first
  const slowest = withRole(roles, 'quarry').reduce<{ pid: string; feet: number } | null>((least, pid) => {
    const feet = bodies.get(pid)?.feet ?? UNKNOWN_BODY.speed;
    return !least || feet < least.feet ? { pid, feet } : least;
  }, null);
  const fastest = mostFeet(withRole(roles, 'pursuer'), bodies);
  if (!slowest || !fastest || Math.abs(fastest.feet - slowest.feet) < MUCH_FASTER_FEET) return null;
  return { faster: fastest.feet > slowest.feet ? 'pursuer' : 'quarry', quarry: slowest.pid, pursuer: fastest.pid };
}

/**
 * Both sides of a running pursuit once the DM's changes are in and others
 * have joined; whoever is taken out counts no more, whoever escaped or is
 * caught still belongs to its side, and whoever joins without a part stands
 * at the side of the way.
 */
export function sidesAfter(state: Pick<EncounterState, 'track'>, changes: ReadonlyMap<string, Pick<PlaceEntry, 'role' | 'fate'>>, joining: ReadonlyMap<string, { role: TrackRole | null }>): { quarry: string[]; pursuers: string[] } {
  const pursuit = state.track?.pursuits[0];
  const side = (role: TrackRole): string[] => [
    ...[...(pursuit?.quarry ?? []), ...(pursuit?.pursuers ?? [])].filter((pid) => (changes.get(pid)?.role ?? roleOn(state, pid)) === role && changes.get(pid)?.fate !== 'gone'),
    ...[...joining].filter(([, entry]) => entry.role === role).map(([pid]) => pid),
  ];
  return { quarry: side('quarry'), pursuers: side('pursuer') };
}

/** The event that starts the pursuit: the quarry together at 0, every pursuer its distance behind; null while a side is empty */
export function pursuitEvent({ id, roles, distances, bodies, rules, surroundings }: PursuitPlan): PursuitEvent | null {
  const quarry = withRole(roles, 'quarry');
  const pursuers = withRole(roles, 'pursuer');
  if (quarry.length === 0 || pursuers.length === 0) return null;
  const runner = (pid: string, at: number): RunnerEntry => {
    const body = bodies.get(pid);
    const { speed, breath } = body ?? { speed: UNKNOWN_BODY.speed, breath: freeSprints(rules, UNKNOWN_BODY.breath) };
    return { pid, at, speed, breath, ...(body?.exhaustion ? { exhaustion: body.exhaustion } : {}) };
  };
  return {
    t: 'pursuit',
    id,
    quarry,
    pursuers,
    // `0 -` instead of a sign: a distance of 0 stays 0
    runners: [...quarry.map((pid) => runner(pid, 0)), ...pursuers.map((pid) => runner(pid, 0 - (distances.get(pid) ?? rules.medium)))],
    rules: roundRules(rules),
    ...(surroundings ? { surroundings } : {}),
  };
}
