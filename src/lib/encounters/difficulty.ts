/**
 * Encounter XP and difficulty (encounter overhaul, phase E2). The budget
 * comes from the SRD 5.2.1 table "XP Budget per Character" (Low, Moderate,
 * High by character level); the budget of a party is the sum over its
 * characters. Opponents count with the XP of their stat block, or the XP of
 * their challenge rating when the stat block has none.
 */
import { challengeDefaults } from '../campaignContent/drafts';

/** Low, Moderate and High budget per character, levels 1 to 20 (SRD 5.2.1) */
export const XP_BUDGET_PER_CHARACTER: readonly (readonly [number, number, number])[] = [
  [50, 75, 100],
  [100, 150, 200],
  [150, 225, 400],
  [250, 375, 500],
  [500, 750, 1100],
  [600, 1000, 1400],
  [750, 1300, 1700],
  [1000, 1700, 2100],
  [1300, 2000, 2600],
  [1600, 2300, 3100],
  [1900, 2900, 4100],
  [2200, 3700, 4700],
  [2600, 4200, 5400],
  [2900, 4900, 6200],
  [3300, 5400, 7800],
  [3800, 6100, 9800],
  [4500, 7200, 11700],
  [5000, 8700, 14200],
  [5500, 10700, 17200],
  [6400, 13200, 22000],
];

export const DIFFICULTIES = ['trivial', 'low', 'moderate', 'high', 'deadly'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface PartyBudget {
  low: number;
  moderate: number;
  high: number;
}

/** Budget of the characters with these levels */
export function partyBudget(levels: readonly number[]): PartyBudget {
  return levels.reduce<PartyBudget>(
    (sum, level) => {
      const row = XP_BUDGET_PER_CHARACTER[Math.min(20, Math.max(1, Math.trunc(level))) - 1];
      return { low: sum.low + row[0], moderate: sum.moderate + row[1], high: sum.high + row[2] };
    },
    { low: 0, moderate: 0, high: 0 },
  );
}

/**
 * Where an encounter's XP lands: below half the Low budget it is trivial,
 * then Low, Moderate and High up to their budgets, and above the High
 * budget deadly (beyond what the table plans for). Trivial and deadly
 * ("Beyond High") are house rule bands around the SRD's three ([LEGAL-3]).
 */
export function difficultyOf(xp: number, budget: PartyBudget): Difficulty | null {
  if (budget.high <= 0) return null;
  if (xp < budget.low / 2) return 'trivial';
  if (xp <= budget.low) return 'low';
  if (xp <= budget.moderate) return 'moderate';
  if (xp <= budget.high) return 'high';
  return 'deadly';
}

/** XP of a stat block: its own value, else the value of its challenge rating */
export function statBlockXp(data: { xp?: unknown; challengeRating?: unknown }): number {
  if (Number.isInteger(data.xp) && (data.xp as number) >= 0) return data.xp as number;
  const cr = Number(data.challengeRating);
  return Number.isFinite(cr) ? challengeDefaults(cr).xp : 0;
}
