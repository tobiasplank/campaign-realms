/**
 * The numbers of a pursuit (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, section
 * 4, phase 2). The SRD 5.2.1 has no chase rules: this is a house rule with
 * our own defaults, and every campaign may play with other numbers
 * (campaigns.module_settings.encounters.pursuit). Only what differs from the
 * defaults is stored, so a better default reaches everyone who never changed
 * it. What the numbers do stands in pursuitTrack.ts.
 */
import type { Json } from '../../types/database.types';
import { isObject, objectWith } from '../validate';

export interface PursuitRules {
  /** Starting distances in feet */
  near: number;
  medium: number;
  far: number;
  /** Athletics or Acrobatics with a Dash, once per turn, and the feet it gains */
  pushDc: number;
  pushFeet: number;
  /** Free sprints before the Constitution modifier: the Proficiency Bonus or a fixed number */
  sprintBase: 'proficiency' | number;
  /** The save after a sprint beyond the free ones: this plus 1 for each of them */
  strainDc: number;
  /** Exhaustion that lowers the Speed to this many feet ends the run */
  breathless: number;
  /** The usual check against a complication and the feet a failure costs, at most half of the way of that turn */
  complicationDc: number;
  complicationLoss: number;
  /** A pursuer whose Dash ends beside the quarry may grab as part of it */
  sprintGrab: boolean;
  /** Escape attempts: from the end of this round, with at least this distance to the nearest pursuer */
  escapeRound: number;
  escapeFeet: number;
}

export const DEFAULT_PURSUIT_RULES: Readonly<PursuitRules> = {
  near: 30,
  medium: 50,
  far: 90,
  pushDc: 15,
  pushFeet: 10,
  sprintBase: 'proficiency',
  strainDc: 10,
  breathless: 10,
  complicationDc: 12,
  complicationLoss: 15,
  sprintGrab: true,
  escapeRound: 2,
  escapeFeet: 30,
};

export type NumberRule = Exclude<keyof PursuitRules, 'sprintBase' | 'sprintGrab'>;

/** What a campaign may choose; distances go in steps of 5 feet */
export const RULE_RANGES: Readonly<Record<NumberRule, { min: number; max: number; step: number }>> = {
  near: { min: 5, max: 500, step: 5 },
  medium: { min: 5, max: 500, step: 5 },
  far: { min: 5, max: 500, step: 5 },
  pushDc: { min: 5, max: 30, step: 1 },
  pushFeet: { min: 0, max: 60, step: 5 },
  strainDc: { min: 1, max: 25, step: 1 },
  breathless: { min: 0, max: 30, step: 5 },
  complicationDc: { min: 5, max: 30, step: 1 },
  complicationLoss: { min: 0, max: 120, step: 5 },
  escapeRound: { min: 1, max: 10, step: 1 },
  escapeFeet: { min: 0, max: 300, step: 5 },
};
export const SPRINT_BASE_MAX = 10;

const RULE_KEYS: readonly string[] = /* @__PURE__ */ Object.keys(DEFAULT_PURSUIT_RULES);

const isNumberRule = (key: string): key is NumberRule => Object.hasOwn(RULE_RANGES, key);

function fits(key: string, value: unknown): boolean {
  if (key === 'sprintGrab') return typeof value === 'boolean';
  if (key === 'sprintBase' && value === 'proficiency') return true;
  if (typeof value !== 'number' || !Number.isInteger(value)) return false;
  if (key === 'sprintBase') return value >= 0 && value <= SPRINT_BASE_MAX;
  if (!isNumberRule(key)) return false;
  const { min, max, step } = RULE_RANGES[key];
  return value >= min && value <= max && value % step === 0;
}

/** Strict parser of a full set of rules (settings wizard, requests); null on anything unexpected */
export function parsePursuitRules(value: unknown): PursuitRules | null {
  const fields = objectWith(value, RULE_KEYS);
  if (!fields || !RULE_KEYS.every((key) => fits(key, fields[key]))) return null;
  return { ...DEFAULT_PURSUIT_RULES, ...fields };
}

/** The rules of a campaign from campaigns.module_settings; what is missing or unknown stays at its default */
export function campaignPursuitRules(moduleSettings: Json | null | undefined): PursuitRules {
  const encounters = isObject(moduleSettings) && isObject(moduleSettings.encounters) ? moduleSettings.encounters : {};
  const stored = isObject(encounters.pursuit) ? encounters.pursuit : {};
  return { ...DEFAULT_PURSUIT_RULES, ...Object.fromEntries(Object.entries(stored).filter(([key, value]) => fits(key, value))) };
}

/** What differs from the defaults: the part a campaign stores */
export const changedRules = (rules: PursuitRules): { [key: string]: Json } =>
  Object.fromEntries(Object.entries(rules).filter(([key, value]) => value !== Object.entries(DEFAULT_PURSUIT_RULES).find(([name]) => name === key)?.[1]));

/**
 * The part that counts while a pursuit runs. It travels with the pursuit, so
 * everyone derives the same distances and a later change of the settings
 * never touches a running pursuit.
 */
export type RoundRules = Pick<PursuitRules, 'pushDc' | 'pushFeet' | 'strainDc' | 'breathless' | 'sprintGrab' | 'escapeRound' | 'escapeFeet'> & Partial<Pick<PursuitRules, 'complicationDc' | 'complicationLoss'>>;

const ROUND_KEYS: readonly string[] = ['pushDc', 'pushFeet', 'strainDc', 'breathless', 'sprintGrab', 'escapeRound', 'escapeFeet'];
/** Came with complications; pursuits begun before carry none */
const LATER_KEYS = ['complicationDc', 'complicationLoss'] as const;

export const roundRules = ({ pushDc, pushFeet, strainDc, breathless, sprintGrab, escapeRound, escapeFeet, complicationDc, complicationLoss }: PursuitRules): Required<RoundRules> => ({ pushDc, pushFeet, strainDc, breathless, sprintGrab, escapeRound, escapeFeet, complicationDc, complicationLoss });

/** Strict parser of the rules a pursuit event carries */
export function parseRoundRules(value: unknown): RoundRules | null {
  const fields = objectWith(value, [...ROUND_KEYS, ...LATER_KEYS]);
  if (!fields || !ROUND_KEYS.every((key) => fits(key, fields[key])) || !LATER_KEYS.every((key) => fields[key] === undefined || fits(key, fields[key]))) return null;
  const rules: RoundRules = roundRules({ ...DEFAULT_PURSUIT_RULES, ...fields });
  for (const key of LATER_KEYS) if (fields[key] === undefined) delete rules[key];
  return rules;
}
