/**
 * Strict parsers of the events of pursuits and grabbing (split from
 * eventParse.ts, plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4): only known keys, ranges and sizes; anything else is null.
 */
import { isObject } from '../validate';
import { isD20s, isExtraCost, isInt, isPid, only, parseTargets, type Unknown } from './eventParts';
import { COMBATANTS_MAX, ROLL_MODES, type AttackMode, type MoveEvent } from './eventTypes';
import { isTableDie, parsePast, TABLE_DIE_TEXT } from './complicationEvents';
import { isDistance, PURSUIT_MOVES, PURSUIT_QUARRIES, type PursuitMove } from './pursuit';
import {
  END_FATES,
  GRAB_WAYS,
  PLACE_FATES,
  POSITION_MAX,
  RUNS_MAX,
  SIGHT_REASONS,
  SPRINT_COSTS,
  SURROUNDINGS,
  type BreakEvent,
  type ChaseOffEvent,
  type LateRunner,
  type InitiativeDie,
  type GrabEvent,
  type PlaceEntry,
  type PlaceEvent,
  type PlannedPursuit,
  type PursuitEvent,
  type RoundEndEvent,
  type RunEntry,
  type RunEvent,
  type RunnerEntry,
  type SightEntry,
  type SightEvent,
  type SlipEntry,
  type SlipEvent,
  type SlippedEvent,
  type TableDieEvent,
} from './pursuitEvents';
import { parseRoundRules } from './pursuitRules';

const PURSUIT_SIDES = ['quarry', 'pursuer'] as const;

export function parseMove(value: Record<string, unknown>): MoveEvent | null {
  if (!only(value, ['t', 'pid', 'round', 'move', 'mode', 'dice', 'mod', 'perception', 'speed', 'con']) || !isPid(value.pid) || !isInt(value.round, 1, 1000) || !isInt(value.mod, -30, 30)) return null;
  if (!(PURSUIT_MOVES as readonly unknown[]).includes(value.move) || !isD20s(value.dice, value.mode)) return null;
  if (value.perception !== undefined && !isInt(value.perception, 0, 40)) return null;
  if (value.speed !== undefined && !isInt(value.speed, 0, 300)) return null;
  let con: MoveEvent['con'];
  if (value.con !== undefined) {
    if (!isObject(value.con) || !only(value.con, ['dice', 'mod']) || !isD20s(value.con.dice, 'normal') || !isInt(value.con.mod, -30, 30)) return null;
    con = { dice: value.con.dice, mod: value.con.mod };
  }
  return {
    t: 'move',
    pid: value.pid,
    round: value.round,
    move: value.move as PursuitMove,
    mode: value.mode as AttackMode,
    dice: value.dice,
    mod: value.mod,
    ...(value.perception !== undefined ? { perception: value.perception as number } : {}),
    ...(value.speed !== undefined ? { speed: value.speed as number } : {}),
    ...(con ? { con } : {}),
  };
}

function parseRunner(value: unknown): RunnerEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'at', 'speed', 'breath', 'exhaustion']) || !isPid(value.pid)) return null;
  const { at, speed, breath, exhaustion } = value;
  if (!isInt(at, -POSITION_MAX, POSITION_MAX) || !isInt(speed, 0, 300) || !isInt(breath, 1, 30)) return null;
  if (exhaustion === undefined) return { pid: value.pid, at, speed, breath };
  return isInt(exhaustion, 1, 6) ? { pid: value.pid, at, speed, breath, exhaustion } : null;
}

export function parsePursuit(value: Unknown): PursuitEvent | null {
  if (!only(value, ['t', 'id', 'quarry', 'pursuers', 'runners', 'rules', 'surroundings']) || !isPid(value.id)) return null;
  const quarry = parseTargets(value.quarry, COMBATANTS_MAX);
  const pursuers = parseTargets(value.pursuers, COMBATANTS_MAX);
  if (!quarry?.length || !pursuers?.length || quarry.some((pid) => pursuers.includes(pid))) return null;
  if (!Array.isArray(value.runners) || value.runners.length > COMBATANTS_MAX) return null;
  const runners = value.runners.flatMap((item) => parseRunner(item) ?? []);
  const rules = parseRoundRules(value.rules);
  if (!rules || runners.length !== value.runners.length || new Set(runners.map((item) => item.pid)).size !== runners.length) return null;
  const surroundings = SURROUNDINGS.find((item) => item === value.surroundings);
  if (value.surroundings !== undefined && !surroundings) return null;
  return { t: 'pursuit', id: value.id, quarry, pursuers, runners, rules, ...(surroundings ? { surroundings } : {}) };
}

/** A d20 roll with its modifier; undefined when absent, null when malformed */
function parseCheck(value: unknown): RunEntry['push'] | null {
  if (value === undefined) return undefined;
  if (!isObject(value) || !only(value, ['mode', 'dice', 'mod']) || !isD20s(value.dice, value.mode) || !isInt(value.mod, -30, 30)) return null;
  const mode = ROLL_MODES.find((item) => item === value.mode);
  return mode ? { mode, dice: value.dice, mod: value.mod } : null;
}

function parseRunEntry(value: unknown): RunEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'feet', 'sprint', 'push', 'con', 'past']) || !isPid(value.pid) || !isInt(value.feet, 0, 900)) return null;
  const sprint = SPRINT_COSTS.find((item) => item === value.sprint);
  const push = parseCheck(value.push);
  const con = parseCheck(value.con);
  const past = value.past === undefined ? undefined : parsePast(value.past);
  // Only a sprint can be pushed or ask for a save
  if (push === null || con === null || past === null || (value.sprint !== undefined && !sprint) || ((push || con) && !sprint)) return null;
  return { pid: value.pid, feet: value.feet, ...(sprint ? { sprint } : {}), ...(push ? { push } : {}), ...(con ? { con } : {}), ...(past ? { past } : {}) };
}

export function parseRun(value: Unknown): RunEvent | null {
  if (!only(value, ['t', 'round', 'runs']) || !isInt(value.round, 1, 10_000) || !Array.isArray(value.runs) || value.runs.length === 0 || value.runs.length > RUNS_MAX) return null;
  const runs = value.runs.flatMap((item) => parseRunEntry(item) ?? []);
  return runs.length === value.runs.length && new Set(runs.map((item) => item.pid)).size === runs.length ? { t: 'run', round: value.round, runs } : null;
}

export function parseGrab(value: Unknown): GrabEvent | null {
  const { pid, target, dc, cost } = value;
  const way = GRAB_WAYS.find((item) => item === value.way);
  if (!only(value, ['t', 'pid', 'target', 'dc', 'way', 'run', 'cost']) || !isPid(pid) || !isPid(target) || pid === target || !isInt(dc, 1, 40) || !way) return null;
  // As part of a Dash it holds and costs nothing more
  if (value.run !== undefined && (value.run !== true || way !== 'hold' || cost !== undefined)) return null;
  if (cost !== undefined && !isExtraCost(cost)) return null;
  return { t: 'grab', pid, target, dc, way, ...(value.run ? { run: true as const } : {}), ...(isExtraCost(cost) ? { cost } : {}) };
}

export function parseBreak(value: Unknown): BreakEvent | null {
  const { pid, by, mode, dice, mod } = value;
  if (!only(value, ['t', 'pid', 'by', 'mode', 'dice', 'mod']) || !isPid(pid) || !isPid(by) || pid === by) return null;
  const check = parseCheck({ mode, dice, mod });
  return check ? { t: 'break', pid, by, ...check } : null;
}

function parsePlaceEntry(value: unknown): PlaceEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'at', 'fate', 'role']) || !isPid(value.pid)) return null;
  const { at } = value;
  const fate = PLACE_FATES.find((item) => item === value.fate);
  const role = PURSUIT_SIDES.find((item) => item === value.role);
  if ((at !== undefined && !isInt(at, -POSITION_MAX, POSITION_MAX)) || (value.fate !== undefined && !fate) || (value.role !== undefined && !role)) return null;
  if (at === undefined && !fate && !role) return null;
  return { pid: value.pid, ...(at !== undefined ? { at } : {}), ...(fate ? { fate } : {}), ...(role ? { role } : {}) };
}

/** A list of entries, each about someone else; null when one doesn't parse */
function eachOnce<T extends { pid: string }>(value: unknown, parse: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > COMBATANTS_MAX) return null;
  const entries = value.flatMap((item) => parse(item) ?? []);
  return entries.length === value.length && new Set(entries.map((item) => item.pid)).size === entries.length ? entries : null;
}

export function parsePlace(value: Unknown): PlaceEvent | null {
  const places = only(value, ['t', 'places']) ? eachOnce(value.places, parsePlaceEntry) : null;
  return places ? { t: 'place', places } : null;
}

function parseInitiativeDie(value: unknown): { pid: string; die: number; mod: number } | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const [pid, die, mod]: unknown[] = value;
  return isPid(pid) && isInt(die, 1, 20) && isInt(mod, -10, 40) ? { pid, die, mod } : null;
}

function parseLateRunner(value: unknown): { pid: string; round: number } | null {
  if (!Array.isArray(value) || value.length !== 2) return null;
  const [pid, round]: unknown[] = value;
  return isPid(pid) && isRound(round) ? { pid, round } : null;
}

export function parseChaseOff(value: Unknown): ChaseOffEvent | null {
  const { fight } = value;
  if (!only(value, ['t', 'fates', 'fight', 'rolls', 'arrives']) || (fight !== undefined && fight !== true) || ((value.rolls !== undefined || value.arrives !== undefined) && !fight)) return null;
  const rolls = value.rolls === undefined ? [] : eachOnce(value.rolls, parseInitiativeDie);
  const late = value.arrives === undefined ? [] : eachOnce(value.arrives, parseLateRunner);
  if (!rolls || !late) return null;
  const goesOn: Pick<ChaseOffEvent, 'fight' | 'rolls' | 'arrives'> = { ...(fight ? { fight } : {}), ...(rolls.length > 0 ? { rolls: rolls.map(({ pid, die, mod }): InitiativeDie => [pid, die, mod]) } : {}), ...(late.length > 0 ? { arrives: late.map(({ pid, round }): LateRunner => [pid, round]) } : {}) };
  if (value.fates === undefined) return { t: 'chaseoff', ...goesOn };
  const fates = eachOnce(value.fates, (item) => {
    if (!isObject(item) || !only(item, ['pid', 'fate']) || !isPid(item.pid)) return null;
    const fate = END_FATES.find((entry) => entry === item.fate);
    return fate ? { pid: item.pid, fate } : null;
  });
  return fates ? { t: 'chaseoff', fates, ...goesOn } : null;
}

export function parsePlanned(value: Unknown): ({ t: 'planned' } & PlannedPursuit) | null {
  const quarry = PURSUIT_QUARRIES.find((item) => item === value.quarry);
  const surroundings = SURROUNDINGS.find((item) => item === value.surroundings);
  const { distance } = value;
  if (!only(value, ['t', 'quarry', 'distance', 'surroundings']) || !quarry || (value.surroundings !== undefined && !surroundings) || (distance !== undefined && !isDistance(distance))) return null;
  return { t: 'planned', quarry, ...(isDistance(distance) ? { distance } : {}), ...(surroundings ? { surroundings } : {}) };
}

const isRound = (value: unknown): value is number => isInt(value, 1, 10_000);

export function parseRoundEnd(value: Unknown): RoundEndEvent | null {
  if (!only(value, ['t', 'round', 'die', 'hidden']) || !isRound(value.round)) return null;
  if (value.hidden !== undefined) return value.hidden === true && value.die === undefined ? { t: 'roundend', round: value.round, hidden: true } : null;
  if (value.die === undefined) return { t: 'roundend', round: value.round };
  return isTableDie(value.die) ? { t: 'roundend', round: value.round, die: value.die } : null;
}

export const parseTableDie = (value: Unknown): TableDieEvent | null => (only(value, ['t', 'round', 'die']) && isRound(value.round) && typeof value.die === 'string' && TABLE_DIE_TEXT.test(value.die) && isTableDie(Number(value.die)) ? { t: 'tabledie', round: value.round, die: value.die } : null);

function parseSightEntry(value: unknown): SightEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'mode', 'reason']) || !isPid(value.pid)) return null;
  const mode = ROLL_MODES.find((item) => item === value.mode);
  if (!mode) return null;
  if (value.reason === undefined) return { pid: value.pid, mode };
  const reason = mode === 'normal' ? undefined : SIGHT_REASONS[mode].find((item) => item === value.reason);
  return reason ? { pid: value.pid, mode, reason } : null;
}

export function parseSight(value: Unknown): SightEvent | null {
  const quarry = only(value, ['t', 'round', 'quarry']) ? eachOnce(value.quarry, parseSightEntry) : null;
  return quarry && isRound(value.round) ? { t: 'sight', round: value.round, quarry } : null;
}

function parseSlipEntry(value: unknown): SlipEntry | null {
  if (!isObject(value) || !only(value, ['pid', 'mode', 'dice', 'mod']) || !isPid(value.pid)) return null;
  const check = parseCheck({ mode: value.mode, dice: value.dice, mod: value.mod });
  return check ? { pid: value.pid, ...check } : null;
}

export function parseSlip(value: Unknown): SlipEvent | null {
  const rolls = only(value, ['t', 'round', 'rolls']) ? eachOnce(value.rolls, parseSlipEntry) : null;
  return rolls && isRound(value.round) ? { t: 'slip', round: value.round, rolls } : null;
}

export function parseSlipped(value: Unknown): SlippedEvent | null {
  if (!only(value, ['t', 'round', 'results']) || !isRound(value.round)) return null;
  const results = eachOnce(value.results, (item) => (isObject(item) && only(item, ['pid', 'roll', 'escaped']) && isPid(item.pid) && isInt(item.roll, 1, Number.MAX_SAFE_INTEGER) && typeof item.escaped === 'boolean' ? { pid: item.pid, roll: item.roll, escaped: item.escaped } : null));
  return results ? { t: 'slipped', round: value.round, results } : null;
}
