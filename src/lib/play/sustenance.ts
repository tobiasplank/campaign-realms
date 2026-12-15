/**
 * Food and water of the day (SRD 5.2.1 Rules Glossary, "Malnutrition" and
 * "Dehydration"), kept in the play state:
 *
 * - A creature needs food (pounds) and water (gallons) per day by size
 *   (`dailyNeeds`). A Ration counts as a day's food.
 * - At the end of a day: less than half the water gives 1 Exhaustion level.
 *   Some food but less than half calls for a DC 10 Constitution save (1
 *   Exhaustion level on a failure). No food at all for 5 days gives 1 level
 *   at the end of the fifth day and every day after.
 * - The player ends the day on the sheet; the meters then start over.
 */

export interface Sustenance {
  /** Food eaten today, in pounds */
  food: number;
  /** Water drunk today, in gallons */
  water: number;
  /** Days in a row without any food */
  fasting: number;
}

export const EMPTY_SUSTENANCE: Sustenance = { food: 0, water: 0, fasting: 0 };

const round = (value: number) => Math.round(value * 1000) / 1000;

export const eat = (sustenance: Sustenance | undefined, pounds: number): Sustenance => {
  const current = sustenance ?? EMPTY_SUSTENANCE;
  return { ...current, food: round(current.food + pounds) };
};

export const drink = (sustenance: Sustenance | undefined, gallons: number): Sustenance => {
  const current = sustenance ?? EMPTY_SUSTENANCE;
  return { ...current, water: round(current.water + gallons) };
};

/** What the end of the day brings: Exhaustion levels gained for sure, and whether a Constitution save (DC 10) decides one more */
export interface DayEnd {
  next: Sustenance;
  exhaustion: number;
  foodSave: boolean;
  thirsty: boolean;
  starving: boolean;
}

/** DC of the Constitution save for eating less than half the food needed (SRD "Malnutrition") */
export const FOOD_SAVE_DC = 10;

/** Exhaustion levels a food save adds: one on a failure */
export const foodSaveExhaustion = (total: number): number => (total < FOOD_SAVE_DC ? 1 : 0);

export function endDay(sustenance: Sustenance | undefined, needs: { food: number; water: number }): DayEnd {
  const current = sustenance ?? EMPTY_SUSTENANCE;
  const thirsty = current.water < needs.water / 2;
  const fasting = current.food <= 0 ? current.fasting + 1 : 0;
  const starving = fasting >= 5;
  const foodSave = current.food > 0 && current.food < needs.food / 2;
  return { next: { food: 0, water: 0, fasting }, exhaustion: (thirsty ? 1 : 0) + (starving ? 1 : 0), foodSave, thirsty, starving };
}

const isAmount = (value: unknown, max: number) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;

export function parseSustenance(value: unknown): Sustenance | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { food, water, fasting, ...rest } = value as Record<string, unknown>;
  if (Object.keys(rest).length > 0 || !isAmount(food, 1000) || !isAmount(water, 1000) || !isAmount(fasting, 365) || !Number.isInteger(fasting)) return null;
  return { food: food as number, water: water as number, fasting: fasting as number };
}

const REF = /^[a-z0-9:@._-]{1,200}$/i;

/** Pints left in liquid containers, by item reference */
export function parseLiquids(value: unknown): Record<string, number> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 100 || !entries.every(([ref, pints]) => REF.test(ref) && isAmount(pints, 100000))) return null;
  return Object.fromEntries(entries) as Record<string, number>;
}
