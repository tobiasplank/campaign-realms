/**
 * Numbers the events of a running encounter follow (split from events.ts, fix
 * plan documentation/20261223_audit_2a_fixplan.md, S9): what a roll comes to,
 * which outcome it has, how hit points change (SRD 5.2.1), and the dice.
 */
import { parseDice, type DiceFormula } from '../play/dice';
import type { AttackEvent, AttackMode, AttackOption, AttackOutcome, HealthState, HitPoints, HpChange, RolledDice } from './eventTypes';

/** DC of the Constitution save after damage (SRD 5.2.1): 10 or half the damage, at most 30 */
export const concentrationDc = (damage: number) => Math.min(30, Math.max(10, Math.floor(damage / 2)));

/** What kind of action an option is */
export const actionKind = (option: AttackOption): 'attack' | 'save' | 'effect' => (option.save ? 'save' : option.effect ? 'effect' : 'attack');

/** Damage as dice (`1d8+3`) or a fixed amount (`2`, Unarmed Strike) */
export function parseDamage(text: string): DiceFormula | null {
  const fixed = /^\d{1,3}$/.exec(text.trim());
  return fixed ? { terms: [], modifier: Number(text.trim()) } : parseDice(text);
}

/** The d20 that counts */
export const naturalOf = (mode: AttackMode, dice: readonly number[]) => (mode === 'advantage' ? Math.max(...dice) : mode === 'disadvantage' ? Math.min(...dice) : dice[0]);
export const attackTotal = (event: Pick<AttackEvent, 'mode' | 'dice' | 'mod'>) => naturalOf(event.mode, event.dice) + event.mod;
export const isCritical = (event: Pick<AttackEvent, 'mode' | 'dice'>) => naturalOf(event.mode, event.dice) === 20;
export const damageTotal = (event: Pick<AttackEvent, 'damage'>) => (event.damage ? Math.max(0, event.damage.dice.reduce((sum, die) => sum + die, 0) + event.damage.mod) : 0);

/**
 * Outcome against an armor class (SRD 5.2.1): a natural 20 always hits, a
 * natural 1 always misses, otherwise the total must reach the AC.
 */
export function attackOutcome(event: Pick<AttackEvent, 'mode' | 'dice' | 'mod'>, ac: number): 'hit' | 'miss' {
  const natural = naturalOf(event.mode, event.dice);
  if (natural === 20) return 'hit';
  if (natural === 1) return 'miss';
  return attackTotal(event) >= ac ? 'hit' : 'miss';
}

/** Damage an outcome applies */
export const outcomeAmount = (outcome: AttackOutcome, damage: number) => (outcome === 'hit' ? damage : outcome === 'half' ? Math.floor(damage / 2) : 0);

/** The total of a rolled formula, never below 0 */
export const rolledTotal = (rolled: RolledDice | null | undefined) => (rolled ? Math.max(0, rolled.dice.reduce((sum, die) => sum + die, 0) + rolled.mod) : 0);

/** Outcome of a target's part of a save action: a success halves or prevents, a failure takes it all */
export const saveOutcome = (total: number, dc: number, half: boolean, damage: number): AttackOutcome => (total >= dc ? (half && damage > 0 ? 'half' : 'none') : 'hit');

/** Applies one change; temporary hit points absorb damage first (SRD 5.2.1) */
export function applyHpChange(current: HitPoints | null, change: HpChange, amount: number): HitPoints | null {
  if (change === 'max') return { hpMax: amount, hp: current ? Math.min(amount, current.hp + Math.max(0, amount - current.hpMax)) : amount, temp: current?.temp ?? 0 };
  if (!current) return null;
  switch (change) {
    case 'damage': {
      const absorbed = Math.min(current.temp, amount);
      return { ...current, temp: current.temp - absorbed, hp: Math.max(0, current.hp - (amount - absorbed)) };
    }
    case 'heal':
      return { ...current, hp: Math.min(current.hpMax, current.hp + amount) };
    case 'temp':
      return { ...current, temp: amount };
  }
}

/**
 * What players see, derived from the hit points: unhurt at full, scratched
 * above half, bloodied above a quarter, nearly defeated above 0, defeated at 0.
 */
export function healthOf(hp: number, hpMax: number): HealthState {
  if (hp <= 0) return 'defeated';
  if (hp >= hpMax) return 'unhurt';
  if (hp * 2 > hpMax) return 'scratched';
  if (hp * 4 > hpMax) return 'bloodied';
  return 'nearly';
}

/** A short random id for a combatant */
export function newPid(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join('');
}

/** A fair d6 (crypto.getRandomValues, no modulo bias) */
export function rollD6(): number {
  const buffer = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < 252) return (buffer[0] % 6) + 1;
  }
}

/** A fair d20 (crypto.getRandomValues, no modulo bias) */
export function rollD20(): number {
  const buffer = new Uint8Array(1);
  for (;;) {
    crypto.getRandomValues(buffer);
    if (buffer[0] < 240) return (buffer[0] % 20) + 1;
  }
}

export interface InitiativeRoll {
  dice: number[];
  mod: number;
  value: number;
}

/** Initiative roll: two d20 with disadvantage (surprised), the lower one counts */
export function rollInitiative(mod: number, surprised = false): InitiativeRoll {
  const dice = surprised ? [rollD20(), rollD20()] : [rollD20()];
  return { dice, mod, value: Math.min(...dice) + mod };
}

/** A value a DM role sets by hand, shaped as a die plus a modifier */
export function manualInitiative(value: number): InitiativeRoll {
  const die = Math.min(20, Math.max(1, value));
  return { dice: [die], mod: value - die, value };
}
