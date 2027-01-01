/**
 * Numbers of monster stat blocks (SRD 5.2.1, "Monsters"): experience points
 * and proficiency bonus of a challenge rating, the average of hit dice.
 */
const XP_BY_CR: Record<number, number> = {
  0: 10, 0.125: 25, 0.25: 50, 0.5: 100, 1: 200, 2: 450, 3: 700, 4: 1100, 5: 1800, 6: 2300, 7: 2900, 8: 3900, 9: 5000, 10: 5900,
  11: 7200, 12: 8400, 13: 10000, 14: 11500, 15: 13000, 16: 15000, 17: 18000, 18: 20000, 19: 22000, 20: 25000, 21: 33000,
  22: 41000, 23: 50000, 24: 62000, 25: 75000, 26: 90000, 27: 105000, 28: 120000, 29: 135000, 30: 155000,
};

/** XP and proficiency bonus of a challenge rating (SRD 5.2.1, "Monsters") */
export function challengeDefaults(cr: number): { xp: number; proficiencyBonus: number } {
  return { xp: XP_BY_CR[cr] ?? 0, proficiencyBonus: cr < 5 ? 2 : Math.min(9, Math.floor((cr - 1) / 4) + 2) };
}

/** Count, sides and modifier of hit dice ("18d12+126"); null if not hit dice */
function hitDiceOf(formula: string): { count: number; sides: number; modifier: number } | null {
  const match = formula.replace(/\s+/g, '').match(/^([1-9][0-9]?)d(4|6|8|10|12|20)([+-][0-9]{1,3})?$/);
  return match && { count: Number(match[1]), sides: Number(match[2]), modifier: Number(match[3] ?? 0) };
}

/** Least and most hit points a roll of these hit dice gives */
export function rangeOfDice(formula: string): { min: number; max: number } | null {
  const dice = hitDiceOf(formula);
  return dice && { min: Math.max(1, dice.count + dice.modifier), max: Math.max(1, dice.count * dice.sides + dice.modifier) };
}

/** "18d12+126": average of the dice plus the modifier, rounded down; null if not hit dice */
export function averageOfDice(formula: string): number | null {
  const dice = hitDiceOf(formula);
  return dice && Math.max(1, Math.floor((dice.count * (dice.sides + 1)) / 2) + dice.modifier);
}
