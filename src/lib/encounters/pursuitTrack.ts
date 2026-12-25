/**
 * The distance track of a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, sections
 * 3 and 4, phase 2; house rule): how far someone runs in a turn, what a
 * sprint costs, who is closest, when a quarry may be grabbed and when it may
 * slip away. Positions are feet along the track, larger ones are further
 * ahead. Pure; the numbers a campaign may change come from pursuitRules.ts.
 * The older lead track stands in pursuit.ts.
 */
import { exhaustedSpeed, speedWithConditions, type ToggleCondition } from '../play/conditions';
import { abilityModifier } from '../rules/srd521/abilities';
import type { CharacterSheet } from '../rules/srd521/types';
import { isObject } from '../validate';
import type { AttackMode } from './eventTypes';
import type { PursuitRules, RoundRules } from './pursuitRules';

/** Within this many feet a pursuer stands beside the quarry */
export const BESIDE_FEET = 5;

/** What a creature's free sprints come from */
export interface BreathValues {
  proficiency: number;
  /** Constitution modifier */
  con: number;
}

export const sheetBreath = (sheet: CharacterSheet): BreathValues => ({ proficiency: sheet.proficiencyBonus, con: sheet.abilities.con.modifier });

/** From a stat block; null without a Constitution score or Proficiency Bonus */
export function monsterBreath(data: Record<string, unknown>): BreathValues | null {
  const con = isObject(data.abilities) && isObject(data.abilities.con) ? data.abilities.con.score : null;
  const proficiency = data.proficiencyBonus;
  if (typeof con !== 'number' || !Number.isInteger(con) || typeof proficiency !== 'number' || !Number.isInteger(proficiency)) return null;
  return { proficiency, con: abilityModifier(con) };
}

/** Sprints without a save, at least 1 */
export const freeSprints = (rules: Pick<PursuitRules, 'sprintBase'>, { proficiency, con }: BreathValues): number => Math.max(1, (rules.sprintBase === 'proficiency' ? proficiency : rules.sprintBase) + con);

/** DC of the save at the end of a turn after `sprints` sprints in all; null while they are free */
export const sprintDc = (rules: Pick<RoundRules, 'strainDc'>, sprints: number, breath: number): number | null => (sprints > breath ? rules.strainDc + (sprints - breath) : null);

/** Feet a creature may move in its turn: its Speed, and once more for each Dash; whoever is Prone first stands up for half its Speed */
export function turnFeet(speed: number, exhaustion: number, conditions: readonly ToggleCondition[], sprints: number): number {
  const once = speedWithConditions(
    speed,
    conditions.map((condition) => ({ condition, from: null })),
    exhaustion,
  );
  return once * (1 + sprints) - (conditions.includes('prone') ? Math.floor(once / 2) : 0);
}

/** What a turn gains on the track: a push adds feet, something in the way costs some (`lostFeet`), nobody ends up further back */
export const runGain = (feet: number, pushed: number, lost = 0): number => Math.max(0, feet + pushed - lost);

/** Exhaustion has lowered the Speed so far that the run is over */
export const isBreathless = (rules: Pick<RoundRules, 'breathless'>, speed: number, exhaustion: number): boolean => exhaustion > 0 && exhaustedSpeed(speed, exhaustion) <= rules.breathless;

export interface Placed {
  pid: string;
  position: number;
}

export const distanceBetween = (a: Pick<Placed, 'position'>, b: Pick<Placed, 'position'>): number => Math.abs(a.position - b.position);

/** Whether a weapon, spell or grab with this reach or range gets there */
export const isWithin = (a: Pick<Placed, 'position'>, b: Pick<Placed, 'position'>, feet: number): boolean => distanceBetween(a, b) <= feet;

/** Distance of a quarry to its closest pursuer; null when nobody is after it any more */
export const nearestDistance = (quarry: Placed, pursuers: readonly Placed[]): number | null => (pursuers.length > 0 ? Math.min(...pursuers.map((pursuer) => distanceBetween(quarry, pursuer))) : null);

/** The pursuer closest to any quarry; the first of the list on a tie */
export function frontRunner<T extends Placed>(quarries: readonly Placed[], pursuers: readonly T[]): T | null {
  let best: { pursuer: T; distance: number } | null = null;
  for (const pursuer of pursuers) {
    const distance = nearestDistance(pursuer, quarries);
    if (distance !== null && (!best || distance < best.distance)) best = { pursuer, distance };
  }
  return best?.pursuer ?? null;
}

/** Whether a pursuer that just moved may grab the quarry as part of its Dash */
export const mayGrab = (rules: Pick<RoundRules, 'sprintGrab'>, sprinted: boolean, pursuer: Placed, quarry: Placed): boolean => rules.sprintGrab && sprinted && isWithin(pursuer, quarry, BESIDE_FEET);

/** In full run the quarry saves with Advantage, unless a second pursuer is beside it */
export const grabSaveMode = (quarry: Placed, pursuers: readonly Placed[]): AttackMode => (pursuers.filter((pursuer) => isWithin(pursuer, quarry, BESIDE_FEET)).length > 1 ? 'normal' : 'advantage');

/** Whether a quarry out of sight may try to slip away at the end of a round of the pursuit (from 1) */
export const mayEscape = (rules: Pick<RoundRules, 'escapeRound' | 'escapeFeet'>, round: number, nearest: number | null): boolean => round >= rules.escapeRound && (nearest === null || nearest >= rules.escapeFeet);

/** Stealth has to beat the highest passive Perception among the quarry's own pursuers */
export const slipsAway = (stealth: number, perceptions: readonly number[]): boolean => perceptions.every((perception) => stealth > perception);
