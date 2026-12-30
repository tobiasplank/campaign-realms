/**
 * Dice rolls for the interactive character sheet. Everything is pure except
 * the default random source, so tests pass their own `Rng`.
 */

/** Returns an integer from 1 to `sides` */
export type Rng = (sides: number) => number;

/** A formula in the reader's notation (`2W6+3` in German); `dieSymbol` is the language's die letter */
export const localDice = (formula: string, labels: { dieSymbol: string }): string => formula.replace(/(\d*)d(\d+)/g, `$1${labels.dieSymbol}$2`).replaceAll('-', '−');

export const DIE_SIZES = [4, 6, 8, 10, 12, 20, 100] as const;
export type DieSize = (typeof DIE_SIZES)[number];
/** Dice a formula may name: the tray's and the d3 of SRD texts (charges an item regains), which the tray doesn't offer */
const FORMULA_DIE_SIZES: readonly number[] = /* @__PURE__ */ [3].concat(DIE_SIZES);

/** Uniform roll from the Web Crypto API (rejection sampling, no modulo bias) */
export const cryptoRng: Rng = (sides) => {
  const limit = Math.floor(0x1_0000_0000 / sides) * sides;
  const buffer = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < limit) return (buffer[0] % sides) + 1;
  }
};

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

export interface DiceTerm {
  count: number;
  sides: number;
}

export interface DiceFormula {
  terms: DiceTerm[];
  modifier: number;
}

const MAX_DICE = 100;
const TERM = /^(\d{0,3})d(\d{1,3})$/;

/**
 * Parses formulas like `1d8`, `2d6+3`, `d20-1` or `1d6+1d4+2` (also `2W6`). Dice sizes
 * are limited to the usual dice; at most 100 dice per formula.
 */
export function parseDice(text: string): DiceFormula | null {
  // German notation writes W (Würfel) for d
  const compact = text.replace(/\s+/g, '').toLowerCase().replaceAll('w', 'd');
  if (!compact || compact.length > 40) return null;
  const parts = compact.match(/[+-]?[^+-]+/g);
  if (!parts || parts.join('') !== compact) return null;
  const terms: DiceTerm[] = [];
  let modifier = 0;
  let dice = 0;
  for (const part of parts) {
    const sign = part.startsWith('-') ? -1 : 1;
    const body = part.replace(/^[+-]/, '');
    const term = TERM.exec(body);
    if (term) {
      if (sign < 0) return null;
      const count = term[1] ? Number(term[1]) : 1;
      const sides = Number(term[2]);
      if (count < 1 || !FORMULA_DIE_SIZES.includes(sides)) return null;
      dice += count;
      terms.push({ count, sides });
    } else if (/^\d{1,3}$/.test(body)) {
      modifier += sign * Number(body);
    } else {
      return null;
    }
  }
  if (terms.length === 0 || dice > MAX_DICE) return null;
  return { terms, modifier };
}

export function formatModifier(value: number): string {
  return value === 0 ? '' : value > 0 ? `+${value}` : `${value}`;
}

/** A value with its sign, also `+0`, where a number stands on its own */
export const signed = (value: number): string => (value < 0 ? `−${-value}` : `+${value}`);

export function formatDice(formula: DiceFormula): string {
  return formula.terms.map((term) => `${term.count}d${term.sides}`).join('+') + formatModifier(formula.modifier);
}

export interface DiceResult {
  formula: string;
  /** Every die rolled, grouped by term */
  dice: { sides: number; value: number }[];
  modifier: number;
  total: number;
}

/** Rolls a formula; `doubleDice` rolls every die twice (critical hits) */
export function rollFormula(formula: DiceFormula, rng: Rng = cryptoRng, doubleDice = false): DiceResult {
  const dice: DiceResult['dice'] = [];
  for (const term of formula.terms) {
    const count = doubleDice ? term.count * 2 : term.count;
    for (let index = 0; index < count; index++) dice.push({ sides: term.sides, value: rng(term.sides) });
  }
  const label = doubleDice ? formatDice({ ...formula, terms: formula.terms.map((term) => ({ ...term, count: term.count * 2 })) }) : formatDice(formula);
  return { formula: label, dice, modifier: formula.modifier, total: dice.reduce((sum, die) => sum + die.value, 0) + formula.modifier };
}

export interface D20Result {
  mode: RollMode;
  /** One die, or two with advantage or disadvantage */
  rolls: number[];
  /** The die that counts */
  natural: number;
  modifier: number;
  total: number;
}

export function rollD20(modifier: number, mode: RollMode = 'normal', rng: Rng = cryptoRng): D20Result {
  const rolls = mode === 'normal' ? [rng(20)] : [rng(20), rng(20)];
  const natural = mode === 'advantage' ? Math.max(...rolls) : mode === 'disadvantage' ? Math.min(...rolls) : rolls[0];
  return { mode, rolls, natural, modifier, total: natural + modifier };
}
