/**
 * Companions at the table: hit points, temporary hit points, conditions and
 * notes of each companion (part of the play state, so no DM approval), and
 * the rolls their stat block offers.
 *
 * Companions use the rules for monsters: at 0 hit points they don't make
 * death saving throws, and damage beyond 0 is not tracked. A long rest of
 * the character restores its companions too.
 */
import type { MonsterData } from '../srd/schema';
import { TOGGLE_CONDITIONS, type ToggleCondition } from './conditions';
import { isObject } from '../validate';

export interface CompanionPlay {
  /** Hit points lost; current hit points are `max - damage` */
  damage: number;
  tempHp: number;
  /** The 100% of the temporary hit point ring, as for the character */
  tempMax: number;
  /** Conditions in SRD order; absent when none */
  conditions?: ToggleCondition[];
  /** The player's notes on the companion; absent when empty */
  notes?: string;
}

export const COMPANION_PLAY_LIMITS = { hitPoints: 9999, notes: 4000 } as const;

export const emptyCompanionPlay = (): CompanionPlay => ({ damage: 0, tempHp: 0, tempMax: 0 });

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.trunc(value)));

/** Drops optional fields that are undefined, so the stored JSON stays minimal */
function compact(play: CompanionPlay): CompanionPlay {
  const result = { ...play };
  if (result.conditions === undefined) delete result.conditions;
  if (result.notes === undefined) delete result.notes;
  return result;
}

/** Nothing to store: full hit points, no conditions, no notes */
export const isUntouched = (play: CompanionPlay): boolean =>
  play.damage === 0 && play.tempHp === 0 && play.tempMax === 0 && !play.conditions && !play.notes;

export const companionHp = (play: CompanionPlay, maxHp: number) => Math.max(0, maxHp - play.damage);

/** Damage goes to temporary hit points first; hit points stop at 0 */
export function damageCompanion(play: CompanionPlay, maxHp: number, amount: number): CompanionPlay {
  const value = clamp(amount, 0, COMPANION_PLAY_LIMITS.hitPoints);
  const absorbed = Math.min(play.tempHp, value);
  const tempHp = play.tempHp - absorbed;
  return { ...play, tempHp, tempMax: tempHp === 0 ? 0 : play.tempMax, damage: Math.min(maxHp, play.damage + value - absorbed) };
}

export function healCompanion(play: CompanionPlay, amount: number): CompanionPlay {
  return { ...play, damage: Math.max(0, play.damage - clamp(amount, 0, COMPANION_PLAY_LIMITS.hitPoints)) };
}

/** Temporary hit points replace the old value; see `setTempHp` in state.ts */
export function setCompanionTempHp(play: CompanionPlay, amount: number, base: Pick<CompanionPlay, 'tempHp' | 'tempMax'> = play): CompanionPlay {
  const tempHp = clamp(amount, 0, COMPANION_PLAY_LIMITS.hitPoints);
  const tempMax = tempHp === 0 ? 0 : tempHp > base.tempHp ? tempHp : Math.max(base.tempMax, tempHp);
  return { ...play, tempHp, tempMax };
}

export function setCompanionCondition(play: CompanionPlay, condition: ToggleCondition, on: boolean): CompanionPlay {
  const current = new Set(play.conditions ?? []);
  if (on) current.add(condition);
  else current.delete(condition);
  const conditions = TOGGLE_CONDITIONS.filter((candidate) => current.has(candidate));
  return compact({ ...play, conditions: conditions.length > 0 ? conditions : undefined });
}

export function setCompanionNotes(play: CompanionPlay, notes: string): CompanionPlay {
  const value = notes.slice(0, COMPANION_PLAY_LIMITS.notes);
  return compact({ ...play, notes: value.trim() ? value : undefined });
}

/** Long rest: all hit points back, temporary hit points end */
export const restCompanion = (play: CompanionPlay): CompanionPlay => compact({ ...play, damage: 0, tempHp: 0, tempMax: 0 });

const isCount = (value: unknown, max: number): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max;

/** Strict parser of one companion's play state */
export function parseCompanionPlay(value: unknown): CompanionPlay | null {
  if (!isObject(value)) return null;
  const keys = Object.keys(value);
  const required = ['damage', 'tempHp', 'tempMax'];
  if (!required.every((key) => Object.hasOwn(value, key)) || !keys.every((key) => [...required, 'conditions', 'notes'].includes(key))) return null;
  const { damage, tempHp, tempMax, conditions, notes } = value;
  const limit = COMPANION_PLAY_LIMITS.hitPoints;
  if (!isCount(damage, limit) || !isCount(tempHp, limit) || !isCount(tempMax, limit) || tempMax < tempHp) return null;
  if (
    conditions !== undefined &&
    (!Array.isArray(conditions) ||
      conditions.length === 0 ||
      !conditions.every((condition) => (TOGGLE_CONDITIONS as readonly unknown[]).includes(condition)) ||
      new Set(conditions).size !== conditions.length)
  ) {
    return null;
  }
  if (notes !== undefined && (typeof notes !== 'string' || notes.length > COMPANION_PLAY_LIMITS.notes || notes.trim() === '')) return null;
  return {
    damage,
    tempHp,
    tempMax,
    ...(conditions !== undefined ? { conditions: TOGGLE_CONDITIONS.filter((condition) => (conditions as unknown[]).includes(condition)) } : {}),
    ...(notes !== undefined ? { notes: notes as string } : {}),
  };
}

// ---------------------------------------------------------------------------
// Rolls from the stat block
// ---------------------------------------------------------------------------

export { abilityModifier } from '../rules/srd521/abilities';

export interface CreatureAttack {
  toHit: number;
  /** Only a ranged attack roll ("Melee or Ranged" counts as melee) */
  ranged?: true;
  /** Feet */
  reach?: number;
  /** Normal and long range in feet (the same without a long one) */
  range?: [number, number];
  /** Damage dice of every damage part, joined (`1d8+3+2d6`) */
  damage: string | null;
}

const MINUS = /−/g;

/** Metres of a German text in feet, as the German SRD converts them (1.5 m are 5 feet) */
export const germanFeet = (metres: string): number => Math.round(Number(metres.replace(',', '.')) / 0.3);

/**
 * The attack roll and damage of a stat block action, read from its rules
 * text in English ("*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 7 (1d8 + 3)
 * Bludgeoning damage."; SRD 5.1 creatures: "*Melee Weapon Attack:* +5 to hit,
 * reach 5 ft., one target. *Hit:* 9 (1d12 + 3) slashing damage.") or German
 * ("*Nahkampfangriffswurf:* +5, Reichweite 1,5 m. *Treffer:* 6 (1W6+3)
 * Hiebschaden."). Null when the action is not an attack roll.
 */
export function creatureAttack(text: string): CreatureAttack | null {
  const plain = text.replace(MINUS, '-').replaceAll('*', '');
  const attack = /(?:Attack Roll|(?:Weapon|Spell) Attack|angriffswurf):\s*([+-])\s*(\d{1,2})\b/i.exec(plain);
  if (!attack) return null;
  const toHit = Number(attack[2]) * (attack[1] === '-' ? -1 : 1);
  const after = plain.slice(attack.index).search(/\b(?:Hit|Treffer):/);
  const hit = after >= 0 ? attack.index + after : -1;
  const parts: string[] = [];
  if (hit >= 0) {
    // Damage of the hit sentence only: "Hit: 7 (1d8 + 3) Bludgeoning damage plus 3 (1d6) Fire damage."
    const word = /damage|schaden/.exec(plain.slice(hit));
    const stop = word ? plain.indexOf('.', hit + word.index) : -1;
    const sentence = plain.slice(hit, stop >= 0 ? stop + 1 : undefined);
    let end = 0;
    for (const match of sentence.matchAll(/\d+\s*\((\d+[dW]\d+(?:\s*[+-]\s*\d+)?)\)\s*(?:[A-Za-z]+\s+damage|[A-Za-zÄÖÜäöüß]*schaden)/g)) {
      // "..., or 8 (1d10 + 3) Bludgeoning damage if used with two hands" is an alternative, not more damage
      if (parts.length > 0 && /\b(?:or|oder)\b/.test(sentence.slice(end, match.index))) break;
      parts.push(match[1].replace(/\s+/g, '').replace('W', 'd'));
      end = (match.index ?? 0) + match[0].length;
    }
  }
  const head = plain.slice(0, attack.index + attack[0].length);
  const ranged = /(?:Ranged (?:Attack Roll|Weapon Attack|Spell Attack)|Fernkampfangriffswurf)/i.test(head) && !/(?:Melee or Ranged|Nah-? oder Fernkampf)/i.test(head);
  // The numbers stand between the attack bonus and the hit
  const distances = plain.slice(attack.index, hit >= 0 ? hit : undefined);
  const german = [...distances.matchAll(/\bReichweite (\d{1,4}(?:,\d)?)(?:\/(\d{1,4}(?:,\d)?))? m\b/gi)].map((match) => [germanFeet(match[1]), germanFeet(match[2] ?? match[1])] as const);
  // German has one word for both: the last one is the range unless the attack is melee only
  const far = german.length > 1 || ranged ? german.at(-1) : undefined;
  const near = ranged ? undefined : german[0];
  const reach = /\breach (\d{1,3}) (?:ft|feet)\b/i.exec(distances)?.[1] ?? near?.[0];
  const range = /\brange (\d{1,4})(?:\/(\d{1,4}))? (?:ft|feet)\b/i.exec(distances);
  const span = range ? [Number(range[1]), Number(range[2] ?? range[1])] : far;
  return {
    toHit,
    damage: parts.length > 0 ? parts.join('+') : null,
    ...(ranged ? { ranged: true as const } : {}),
    ...(reach !== undefined ? { reach: Number(reach) } : {}),
    ...(span ? { range: [span[0], span[1]] as [number, number] } : {}),
  };
}

/** What a hit does besides its damage, in the language of the text ("If the target is a Large or smaller creature, it has the Prone condition."); null without */
export function hitEffect(text: string): string | null {
  const plain = text.replaceAll('*', '');
  const hit = /\b(?:Hit|Treffer):\s*/.exec(plain);
  if (!hit) return null;
  const outcome = plain.slice(hit.index + hit[0].length).trim();
  // Damage begins with its average; anything else is the effect as it stands
  const rest = /^\d/.test(outcome) ? /^.*?(?:damage|schaden)\b[^.]*\.\s*(.*)$/is.exec(outcome)?.[1] : outcome;
  return rest?.trim() || null;
}

/** Maximum hit points of a stat block */
export const creatureMaxHp = (data: MonsterData) => Math.max(1, Math.min(COMPANION_PLAY_LIMITS.hitPoints, data.hitPoints.average));
