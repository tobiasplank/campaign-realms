/**
 * Escaping at the end of a pursuit's round (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 5, house rule on SRD terms): what the closing step suggests, how a quarry
 * rolls Dexterity (Stealth), and what the roll has to beat. Exhaustion lowers
 * a roll and passive Perception alike; Disadvantage on ability checks takes 5
 * from passive Perception (SRD 5.2.1). Pure; whether events count is decided
 * by foldEscape.ts.
 */
import { cryptoRng, rollD20, type Rng } from '../play/dice';
import type { AttackMode, PublicEvent, SightReason, SlipEntry } from './events';
import { exhaustionPenalty, type ChaseValues } from './pursuit';
import { canMove, escapeCandidates } from './pursuitState';
import { nearestDistance, slipsAway } from './pursuitTrack';
import type { Combatant, EncounterState, SlipTry, TrackRunner } from './stateTypes';
import { nextTurn } from './turns';

/** What a creature brings to the pursuit: the sheet of a character, the stat block of a creature; DM roles only for creatures */
export type BodyOf = (item: Combatant) => ChaseValues | null | undefined;

/** Passive Perception of a creature nobody knows the values of */
const PERCEPTION_UNKNOWN = 10;

const tired = (runner: Pick<TrackRunner, 'before' | 'gained'>): number => exhaustionPenalty(runner.before + runner.gained);

/** The next turn would open a new round, but first someone could slip away */
export const closingDue = (state: EncounterState): boolean => !!state.track && !state.track.closing && state.turn !== null && (nextTurn(state)?.round ?? 0) > state.round && escapeCandidates(state).length > 0;

/** What "End turn" sends; the event names the turn it ends, so it counts only while that turn runs */
export function turnEnd(state: EncounterState): PublicEvent | null {
  if (closingDue(state)) return { t: 'roundend', round: state.round };
  const next = nextTurn(state);
  return next && { t: 'turn', pid: next.pid, round: next.round, ends: state.turnSeq };
}

/** What the conditions of a quarry say about its attempt; creatures that run together roll once, so one poisoned member hinders all, and only a group without a visible one is unseen */
export function suggestSight(members: readonly Pick<Combatant, 'conditions'>[]): { mode: AttackMode; reason?: SightReason } {
  const unseen = members.every((item) => item.conditions.includes('invisible'));
  const poisoned = members.some((item) => item.conditions.includes('poisoned'));
  if (unseen === poisoned) return { mode: 'normal' };
  return unseen ? { mode: 'advantage', reason: 'invisible' } : { mode: 'disadvantage', reason: 'poisoned' };
}

export interface Watcher {
  item: Combatant;
  perception: number;
  /** Its values aren't known here, so 10 stands in */
  guessed: boolean;
  /** Between it and the quarry */
  feet: number;
}

/** Everyone who still hunts this quarry, the sharpest eyes first */
export function watchersOf(state: EncounterState, pid: string, bodyOf: BodyOf): Watcher[] {
  const { track } = state;
  const quarry = track?.runners.find((runner) => runner.pid === pid);
  if (!track || !quarry) return [];
  const hunters = new Set(track.pursuits.filter((pursuit) => pursuit.quarry.includes(pid)).flatMap((pursuit) => pursuit.pursuers));
  return track.runners
    .flatMap((runner) => {
      const item = state.combatants.find((entry) => entry.pid === runner.pid);
      if (!item || runner.out !== null || !hunters.has(runner.pid) || !canMove(item)) return [];
      const known = bodyOf(item)?.perception;
      const perception = (known ?? PERCEPTION_UNKNOWN) - tired(runner) - (item.conditions.includes('poisoned') ? 5 : 0);
      return [{ item, perception, guessed: known === undefined, feet: nearestDistance(quarry, [runner]) ?? 0 }];
    })
    .sort((a, b) => b.perception - a.perception || a.feet - b.feet);
}

/** What a quarry adds to its Stealth roll */
export function slipMod(state: Pick<EncounterState, 'track'>, item: Combatant, bodyOf: BodyOf): number {
  const runner = state.track?.runners.find((entry) => entry.pid === item.pid);
  return (bodyOf(item)?.stealth ?? 0) - (runner ? tired(runner) : 0);
}

/** Creatures that run together roll once */
export function slipRolls(members: readonly { pid: string; mod: number }[], mode: AttackMode, rng: Rng = cryptoRng): SlipEntry[] {
  const dice = rollD20(0, mode, rng).rolls;
  return members.map(({ pid, mod }) => ({ pid, mode, dice, mod }));
}

/** Whether a roll gets the quarry away; null before it rolled */
export const slipResult = (state: EncounterState, entry: Pick<SlipTry, 'pid' | 'slip'>, bodyOf: BodyOf): boolean | null => entry.slip && slipsAway(entry.slip.total, watchersOf(state, entry.pid, bodyOf).map((watcher) => watcher.perception));

/** A player rolled otherwise than suggested: a DM role looks at it before it counts */
export const slipDeviates = (entry: Pick<SlipTry, 'mode' | 'slip'>): boolean => entry.slip !== null && entry.slip.mode !== entry.mode;

/** Whether a DM role's browser may compare the roll by itself */
export const slipSettles = (state: EncounterState, entry: Pick<SlipTry, 'pid' | 'mode' | 'slip'>, bodyOf: BodyOf): boolean => !slipDeviates(entry) && watchersOf(state, entry.pid, bodyOf).every((watcher) => !watcher.guessed);

export interface Comparison {
  /** Event number of the roll */
  seq: number;
  pid: string;
  escaped: boolean;
}

/** Rolls a DM role's browser compares by itself */
export const comparisons = (state: EncounterState, bodyOf: BodyOf): Comparison[] =>
  (state.track?.closing?.tries ?? []).flatMap((entry) =>
    entry.outcome === 'rolled' && entry.slip && slipSettles(state, entry, bodyOf) ? [{ seq: entry.slip.seq, pid: entry.pid, escaped: slipResult(state, entry, bodyOf) === true }] : [],
  );

/** Milliseconds before a comparison that could not be sent goes out again, one for each try; afterwards the DM role does it by hand */
const COMPARE_RETRIES: readonly number[] = [3000, 6000, 12000];

/** Keeps a comparison from going out twice while it is on its way, and offers it again when sending failed */
export function compareQueue() {
  const sent = new Set<number>();
  let failures = 0;
  return {
    /** What to send now */
    take(state: EncounterState, bodyOf: BodyOf): Comparison[] {
      const due = comparisons(state, bodyOf).filter(({ seq }) => !sent.has(seq));
      for (const { seq } of due) sent.add(seq);
      return due;
    },
    /** After sending: the pause before `release`, so a lost connection isn't asked without end; null when there is nothing to repeat */
    settle(stored: boolean): number | null {
      const wait = stored ? null : (COMPARE_RETRIES[failures] ?? null);
      failures = stored ? 0 : failures + 1;
      return wait;
    },
    release(batch: readonly Comparison[]): void {
      for (const { seq } of batch) sent.delete(seq);
    },
  };
}
