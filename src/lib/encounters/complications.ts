/**
 * Complications of a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 5 and phase 4, release 2; house rule): the default tables, the draw at the
 * start of a round, what someone has to get past and the rolls for it, who
 * helps and whom a run passes. The words of the tables are our own and stand
 * in the dictionaries. Pure; whether events count is decided by
 * foldComplications.ts.
 */
import { cryptoRng, rollD20, rollFormula, type Rng } from '../play/dice';
import type { Ability } from '../srd/schema';
import type { Skill } from '../srd/vocabulary';
import { DC_MAX, type Complication, type Hurdle, type PastEntry, type Way } from './complicationEvents';
import { naturalOf, parseDamage, SURROUNDINGS, type AttackMode, type PublicEvent, type Surroundings } from './events';
import { exhaustionPenalty } from './pursuit';
import { DEFAULT_PURSUIT_RULES, type RoundRules } from './pursuitRules';
import { relationBetween } from './factionState';
import { canMove, escapeCandidates } from './pursuitState';
import { distanceBetween, BESIDE_FEET } from './pursuitTrack';
import { SEND_RETRIES } from './escape';
import type { TableDieEvent } from './pursuitEvents';
import type { AttackRecord, ClosingState, EncounterState, TrackRunner } from './stateTypes';
import { turnAfter } from './turns';

/** A default table is rolled with a d12; its entries stand on 1 to 6, from 7 the way is free */
export const TABLE_DIE = 12;
export const TABLE_ENTRIES = 6;
/** The other of Athletics and Acrobatics is harder by this */
const OTHER_WAY = 2;

type Check = { skill: Skill } | { save: Ability };
interface TableEntry {
  check: Check;
  damage?: string;
  veil?: true;
}

const athletics: Check = { skill: 'athletics' };
const acrobatics: Check = { skill: 'acrobatics' };
const survival: Check = { skill: 'survival' };
const perception: Check = { skill: 'perception' };
const con: Check = { save: 'con' };
const dex: Check = { save: 'dex' };

const TABLES: Readonly<Record<Surroundings, readonly TableEntry[]>> = {
  town: [{ check: acrobatics }, { check: acrobatics }, { check: acrobatics }, { check: acrobatics }, { check: perception }, { check: dex }],
  forest: [{ check: acrobatics }, { check: athletics, damage: '1d4' }, { check: survival }, { check: acrobatics }, { check: athletics }, { check: survival, veil: true }],
  road: [{ check: athletics }, { check: acrobatics }, { check: athletics }, { check: athletics }, { check: acrobatics }, { check: athletics }],
  desert: [{ check: athletics }, { check: perception }, { check: perception }, { check: con, veil: true }, { check: athletics }, { check: acrobatics }],
  snow: [{ check: athletics }, { check: acrobatics }, { check: dex }, { check: con }, { check: acrobatics }, { check: survival, veil: true }],
  mountains: [{ check: acrobatics }, { check: acrobatics }, { check: dex, damage: '1d6' }, { check: athletics }, { check: survival }, { check: survival, veil: true }],
  swamp: [{ check: athletics }, { check: acrobatics }, { check: con }, { check: perception }, { check: athletics }, { check: survival, veil: true }],
  caves: [{ check: perception }, { check: athletics }, { check: acrobatics }, { check: athletics }, { check: con }, { check: perception, veil: true }],
  coast: [{ check: acrobatics }, { check: acrobatics }, { check: dex }, { check: athletics }, { check: athletics }, { check: acrobatics, veil: true }],
  village: [{ check: acrobatics }, { check: athletics }, { check: survival }, { check: acrobatics }, { check: athletics }, { check: perception, veil: true }],
  outpost: [{ check: athletics }, { check: acrobatics }, { check: dex }, { check: athletics }, { check: perception }, { check: con, veil: true }],
  indoors: [{ check: acrobatics }, { check: athletics }, { check: dex }, { check: acrobatics }, { check: perception }, { check: con, veil: true }],
  market: [{ check: athletics }, { check: acrobatics }, { check: dex }, { check: acrobatics }, { check: athletics }, { check: perception, veil: true }],
};

/** DC and loss of a pursuit; those begun before release 2 carry none */
export const complicationNumbers = (rules: Pick<RoundRules, 'complicationDc' | 'complicationLoss'>): { dc: number; loss: number } => ({
  dc: rules.complicationDc ?? DEFAULT_PURSUIT_RULES.complicationDc,
  loss: rules.complicationLoss ?? DEFAULT_PURSUIT_RULES.complicationLoss,
});

/** Athletics and Acrobatics stand in for each other at a harder DC */
function waysOf(check: Check, dc: number): Way[] {
  const first: Way = { ...check, dc };
  if (!('skill' in check) || (check.skill !== 'athletics' && check.skill !== 'acrobatics')) return [first];
  return [first, { skill: check.skill === 'athletics' ? 'acrobatics' : 'athletics', dc: Math.min(DC_MAX, dc + OTHER_WAY) }];
}

/** The entries of a default table with the numbers of the pursuit, from 1 */
export function tableOf(surroundings: Surroundings, rules: Pick<RoundRules, 'complicationDc' | 'complicationLoss'>): Complication[] {
  const { dc, loss } = complicationNumbers(rules);
  return TABLES[surroundings].map(({ check, damage, veil }, index) => ({ id: `${surroundings}-${index + 1}`, affects: 'quarry', ways: waysOf(check, dc), loss, ...(damage ? { damage } : {}), ...(veil ? { veil } : {}) }));
}

/** The words of an entry: a DM role's own ones, or those of a default table in the reader's language */
export function entryText(entry: Complication, entries: Readonly<Record<Surroundings, readonly string[]>>): string {
  if (entry.id === undefined) return entry.text;
  const place = SURROUNDINGS.find((item) => entry.id.startsWith(`${item}-`));
  return (place && entries[place][Number(entry.id.at(-1)) - 1]) ?? '';
}

/** What a die brings; an entry comes once while others of its table are left: then the next unused one above it counts */
export function drawEntry(table: readonly Complication[], die: number, used: readonly string[]): Complication | null {
  if (die > table.length) return null;
  const from = [...table.slice(die - 1), ...table.slice(0, die - 1)];
  return from.find((entry) => entry.id === undefined || !used.includes(entry.id)) ?? from[0] ?? null;
}

/** What the die of the closing step brings, for the DM role that decides; null when the way is free or there is no table */
export function drawnFor(state: EncounterState, die: number | undefined): Complication | null {
  const { track } = state;
  return track?.surroundings && die !== undefined ? drawEntry(tableOf(track.surroundings, track.rules), die, track.used) : null;
}

export const rollTable = (rng: Rng = cryptoRng): number => rng(TABLE_DIE);

/** A DM role's roll in secret for the round that ends */
export const secretRoll = (round: number, rng?: Rng): TableDieEvent => ({ t: 'tabledie', round, die: String(rollTable(rng)).padStart(3, '0') });

/** Rolls once for each closing step with a hidden die; a roll that could not be sent goes out again after a pause, and not without end */
export function secretQueue() {
  let current: number | null = null;
  let waiting = false;
  let failures = 0;
  return {
    /** Whether to roll now */
    take(closing: ClosingState | null | undefined): closing is ClosingState {
      if (!closing?.hidden || closing.die !== undefined) return false;
      if (closing.seq !== current) {
        current = closing.seq;
        failures = 0;
        waiting = false;
      }
      if (waiting) return false;
      waiting = true;
      return true;
    },
    /** After sending: the pause before `release`; null when there is nothing to repeat */
    settle(seq: number, stored: boolean): number | null {
      if (stored || seq !== current) return null;
      return SEND_RETRIES[failures++] ?? null;
    },
    release(seq: number): void {
      if (seq === current) waiting = false;
    },
  };
}

/** Begins the next round with what stands in its way; null when nothing does */
export function openRound(state: EncounterState, die: number | undefined, entry: Complication | null): PublicEvent[] {
  const next = turnAfter(state);
  if (!next) return [];
  const draws = !!state.track?.surroundings && next.round > state.round && (die !== undefined || entry !== null);
  return [...(draws ? [{ t: 'complication' as const, round: next.round, ...(die !== undefined ? { die } : {}), ...(entry ? { entry } : {}) }] : []), { t: 'turn', pid: next.pid, round: next.round, ends: state.turnSeq }];
}

/**
 * What "End turn" sends; a turn event names the turn it ends, so it counts only while that turn runs. At the end of a round of a pursuit the die for the
 * next one is rolled: with something in the way, or a quarry that could slip
 * away, a closing step asks the DM roles first; otherwise it goes on at once.
 * With `hidden` rolls whoever ends the round doesn't roll: the closing step
 * always comes, and a DM role's browser rolls the die in secret.
 */
export function endTurn(state: EncounterState, rng: Rng = cryptoRng, hidden = false): PublicEvent[] {
  const { track } = state;
  const next = turnAfter(state);
  if (!track || !next || state.turn === null || next.round <= state.round) return openRound(state, undefined, null);
  if (track.closing) return openRound(state, track.closing.hidden ? undefined : track.closing.die, null);
  if (hidden && track.surroundings) return [{ t: 'roundend', round: state.round, hidden: true }];
  const die = track.surroundings ? rollTable(rng) : undefined;
  if (escapeCandidates(state).length === 0 && !drawnFor(state, die)) return openRound(state, die, null);
  return [{ t: 'roundend', round: state.round, ...(die !== undefined ? { die } : {}) }];
}

/** Something a run has to get past */
export interface OpenHurdle {
  hurdle: Hurdle;
  /** The entry of the round; null for what a quarry threw */
  entry: Complication | null;
  ways: Way[];
  loss: number;
  damage?: string;
}

/** Where the way stands that a DM role gave an own idea: after those of the entry; null without one */
export const ideaWayOf = ({ entry, ways }: Pick<OpenHurdle, 'entry' | 'ways'>): number | null => (entry && ways.length > entry.ways.length ? entry.ways.length : null);

const lastRun = (state: EncounterState, pid: string): number => state.track?.runs.findLast((run) => run.pid === pid)?.seq ?? 0;

/** What still stands in someone's way in this round */
export function hurdlesOf(state: EncounterState, pid: string): OpenHurdle[] {
  const { track } = state;
  const runner = track?.runners.find((entry) => entry.pid === pid);
  if (!track || !runner || runner.out !== null || runner.ran === state.round) return [];
  const flees = track.pursuits.some((pursuit) => pursuit.quarry.includes(pid));
  const hunted = track.pursuits.filter((pursuit) => pursuit.pursuers.includes(pid)).flatMap((pursuit) => pursuit.quarry);
  const hurdles: OpenHurdle[] = [];
  const scene = track.complication;
  if (scene?.entry && scene.round === state.round) {
    const { entry } = scene;
    const answer = scene.ideas.find((idea) => idea.pid === pid)?.answer ?? null;
    const meets = entry.affects === 'all' ? flees || hunted.length > 0 : entry.affects === 'quarry' ? flees : hunted.length > 0;
    if (meets && entry.ways.length > 0 && answer !== 'free') hurdles.push({ hurdle: 'scene', entry, ways: answer && answer !== 'no' ? [...entry.ways, answer] : entry.ways, loss: entry.loss, ...(entry.damage ? { damage: entry.damage } : {}) });
  }
  const since = lastRun(state, pid);
  // Someone already past the spot has nothing in the way
  if (track.thrown.some((throwing) => hunted.includes(throwing.by) && throwing.seq > since && throwing.round >= state.round - 1 && throwing.at >= runner.position)) {
    const { dc, loss } = complicationNumbers(track.rules);
    hurdles.push({ hurdle: 'thrown', entry: null, ways: waysOf(acrobatics, dc), loss });
  }
  return hurdles;
}

/** What a failure costs: never more than half of the way, in steps of 5 feet */
export const lostFeet = (feet: number, loss: number): number => Math.min(loss, Math.floor(feet / 10) * 5);

/** A companion beside someone took the Help action for it since its last run: Advantage on what stands in the way */
export function helperOf(state: EncounterState, pid: string): string | null {
  const since = lastRun(state, pid);
  return state.acts.findLast((act) => act.action === 'help' && act.target === pid && act.seq > since)?.pid ?? null;
}

/** Whom someone on the track may help: its own side, within 5 feet */
export function helpTargets(state: EncounterState, pid: string): string[] {
  const { track } = state;
  const own = track?.runners.find((runner) => runner.pid === pid && runner.out === null);
  if (!track || !own) return [];
  const mates = new Set(track.pursuits.flatMap(({ quarry, pursuers }) => [quarry, pursuers].filter((side) => side.includes(pid)).flat()));
  return track.runners.filter((runner) => runner.pid !== pid && runner.out === null && mates.has(runner.pid) && distanceBetween(own, runner) <= BESIDE_FEET).map((runner) => runner.pid);
}

/** Adds to a check or save, before Exhaustion */
export type BonusOf = (way: Way) => number;

export interface PastPlan {
  hurdle: Hurdle;
  way: number;
  mode: AttackMode;
}

/**
 * The rolls that go with a run. `dice`: creatures that run together share
 * them, so the first one's are handed on.
 */
export function pastRolls(open: readonly OpenHurdle[], plans: readonly PastPlan[], runner: Pick<TrackRunner, 'before' | 'gained'>, bonusOf: BonusOf, dice: Map<Hurdle, number[]> = new Map(), rng: Rng = cryptoRng): PastEntry[] {
  return open.map(({ hurdle, ways, damage }) => {
    const plan = plans.find((entry) => entry.hurdle === hurdle) ?? { hurdle, way: 0, mode: 'normal' as const };
    const index = ways[plan.way] ? plan.way : 0;
    const rolled = dice.get(hurdle) ?? rollD20(0, plan.mode, rng).rolls;
    dice.set(hurdle, rolled);
    const mod = bonusOf(ways[index]) - exhaustionPenalty(runner.before + runner.gained);
    const formula = damage && naturalOf(plan.mode, rolled) + mod < ways[index].dc ? parseDamage(damage) : null;
    return { hurdle, way: index, mode: plan.mode, dice: rolled, mod, ...(damage && formula ? { harm: { formula: damage, dice: rollFormula(formula, rng).dice.map((die) => die.value), mod: formula.modifier } } : {}) };
  });
}

/** Creatures at the side of the way: on the track, but in no pursuit */
export function bystanders(state: EncounterState): TrackRunner[] {
  const { track } = state;
  return (track?.runners ?? []).filter((runner) => runner.out === null && !track?.pursuits.some((pursuit) => pursuit.quarry.includes(runner.pid) || pursuit.pursuers.includes(runner.pid)));
}

/** A run that passed a creature at the side of the way */
export interface Passing {
  by: string;
  runner: string;
  /** The run */
  seq: number;
}

/** Where the turn before the running one began: what happened since is still talked about */
const lastTurnSeq = (state: EncounterState): number => state.turns.at(-2)?.seq ?? 0;

/**
 * Runs past creatures at the side of the way that may still make an
 * Opportunity Attack: with their Reaction left, not for their own side, and
 * until the turn after the runner's is over, so that a quick "End turn"
 * doesn't take the question away.
 */
export function passedBy(state: EncounterState): Passing[] {
  const since = lastTurnSeq(state);
  const runs = (state.track?.runs ?? []).filter((run) => run.seq > since && run.feet > 0);
  return bystanders(state).flatMap(({ pid, position }) => {
    const item = state.combatants.find((entry) => entry.pid === pid);
    if (!item || !canMove(item) || item.spent.includes('reaction')) return [];
    return runs.flatMap((run): Passing[] => {
      const other = state.combatants.find((entry) => entry.pid === run.pid);
      const passes = run.from <= position && run.from + run.feet > position;
      // Its Reaction comes back with its own turn, the question doesn't
      const struck = state.attacks.some((attack) => attack.pid === pid && attack.target === run.pid && attack.seq > run.seq && !attack.withdrawn);
      return passes && !struck && other && relationBetween(state, item, other) !== 'allied' ? [{ by: pid, runner: run.pid, seq: run.seq }] : [];
    });
  });
}

/** Opportunity Attacks from the side of the way, for their result; a hit stays until its damage is rolled */
export function passingStrikes(state: EncounterState): AttackRecord[] {
  const beside = new Set(bystanders(state).map(({ pid }) => pid));
  const ownTurn = ({ pid, seq }: AttackRecord) => state.turns.findLast((turn) => turn.seq < seq)?.pid === pid;
  return state.attacks.filter((attack) => beside.has(attack.pid) && !ownTurn(attack) && !attack.withdrawn && (attack.seq > lastTurnSeq(state) || (!!attack.later && attack.outcome === 'hit')));
}
