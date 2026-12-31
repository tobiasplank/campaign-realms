/**
 * What a rest brings a character, as the others of the group see it (plan
 * 20261229_plan_shared_rest.md). The owner's browser works it out for a Short
 * and a Long Rest alike, so a DM role can change the length without anybody
 * storing it again. Besides the gains only hit points and their maximum leave
 * the sheet, which the group sees of each other in a fight, too. The rules
 * stand in `src/lib/play/state.ts`.
 */
import { parseLocalizedText, type LocalizedText } from '../srd/content';
import { currentHp, isDead, longRest, shortRest, spentHitDice, spentUses, type CharacterPlayState, type PlayLimits } from '../play/state';
import { clip, hasOnly, isInt, isObject } from '../validate';

export interface RestGain {
  /** Hit points that come back by themselves */
  hp: number;
  /** Hit Point Dice: to spend in a Short Rest, back after a Long Rest */
  dice: { die: number; count: number }[];
  /** Spell slots that come back, Pact Magic included */
  slots: number;
  /** Features and items whose uses come back */
  uses: LocalizedText[];
}

export interface RestGains {
  v: 1;
  /** Finishes a Long Rest in 4 hours */
  trance?: true;
  /** No hit points: this character can't rest (SRD) */
  down?: true;
  /** Hit points before the rest, and their maximum */
  now: number;
  max: number;
  /** What is added to a Hit Point Die */
  con: number;
  short: RestGain;
  long: RestGain;
}

const LIMITS = { dice: 8, uses: 12, name: 60, languages: 4, count: 9_999 } as const;
const DIE_SIZES = [4, 6, 8, 10, 12, 20];

/** At 0 hit points nobody starts a rest */
export const canRest = (state: CharacterPlayState, limits: PlayLimits): boolean => !isDead(state) && currentHp(state, limits) > 0;

const nameOf = (name: LocalizedText): LocalizedText => Object.fromEntries(Object.entries(name).slice(0, LIMITS.languages).map(([lang, text]) => [lang, clip(text, LIMITS.name)]));
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

export function restGains(state: CharacterPlayState, limits: PlayLimits, trance: boolean): RestGains {
  const between = (after: CharacterPlayState, dice: RestGain['dice']): RestGain => ({
    hp: Math.max(0, currentHp(after, limits) - currentHp(state, limits)),
    dice: dice.filter(({ count }) => count > 0).slice(0, LIMITS.dice),
    slots: Math.max(0, sum(state.spentSlots) - sum(after.spentSlots) + state.spentPact - after.spentPact),
    uses: limits.uses.filter((use) => spentUses(after, use.key) < spentUses(state, use.key)).slice(0, LIMITS.uses).map((use) => nameOf(use.name)),
  });
  const spent = (die: number) => spentHitDice(state, die);
  return {
    v: 1,
    ...(trance ? { trance } : {}),
    ...(canRest(state, limits) ? {} : { down: true }),
    now: currentHp(state, limits),
    max: limits.maxHp,
    con: limits.conModifier,
    short: between(shortRest(state, limits), limits.hitDice.map(({ die, count }) => ({ die, count: count - spent(die) }))),
    long: between(longRest(state, limits), limits.hitDice.map(({ die }) => ({ die, count: spent(die) }))),
  };
}

function parseName(value: unknown): LocalizedText | null {
  const name = parseLocalizedText(value);
  const texts = Object.values(name ?? {});
  return texts.length <= LIMITS.languages && texts.every((text) => text.length <= LIMITS.name) ? name : null;
}

function parseGain(value: unknown): RestGain | null {
  if (!isObject(value) || !hasOnly(value, ['hp', 'dice', 'slots', 'uses'])) return null;
  const { hp, dice, slots, uses } = value;
  if (!isInt(hp, 0, LIMITS.count) || !isInt(slots, 0, LIMITS.count)) return null;
  if (!Array.isArray(dice) || dice.length > LIMITS.dice || !Array.isArray(uses) || uses.length > LIMITS.uses) return null;
  const cleanDice: RestGain['dice'] = [];
  for (const entry of dice) {
    if (!isObject(entry) || !hasOnly(entry, ['die', 'count']) || !isInt(entry.die, 4, 20) || !DIE_SIZES.includes(entry.die) || !isInt(entry.count, 1, 100)) return null;
    cleanDice.push({ die: entry.die, count: entry.count });
  }
  const cleanUses: LocalizedText[] = [];
  for (const entry of uses) {
    const name = parseName(entry);
    if (!name) return null;
    cleanUses.push(name);
  }
  return { hp, dice: cleanDice, slots, uses: cleanUses };
}

export function parseRestGains(value: unknown): RestGains | null {
  if (!isObject(value) || value.v !== 1 || !hasOnly(value, ['v', 'trance', 'down', 'now', 'max', 'con', 'short', 'long'])) return null;
  if ((value.trance !== undefined && value.trance !== true) || (value.down !== undefined && value.down !== true) || !isInt(value.con, -10, 30)) return null;
  if (!isInt(value.max, 0, LIMITS.count) || !isInt(value.now, 0, value.max)) return null;
  const [short, long] = [parseGain(value.short), parseGain(value.long)];
  if (!short || !long) return null;
  return { v: 1, ...(value.trance ? { trance: true } : {}), ...(value.down ? { down: true } : {}), now: value.now, max: value.max, con: value.con, short, long };
}
