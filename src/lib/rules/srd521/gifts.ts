/**
 * Gifts of homebrew grants (plan 20261215_plan_homebrew_mechanics_and_reserve.md,
 * A4 and decisions 1 and 2, phase M6): coins, items and experience points a
 * feat, background or species gives once at a level or at every level.
 *
 * The engine never applies them. What the build owes is a pure function of
 * the approved build: the owner's browser books every owed gift it has not
 * booked yet as one ledger entry per key and level, and a DM browser
 * confirms such an entry only when the build owes exactly that gift for that
 * level and no other entry booked it. Everything is owed retroactively:
 * a feat taken later owes the gifts of the levels already gained.
 */
import type { LocalizedText } from '../../srd/content.ts';
import type { ActiveGift, ResolvedBuild } from './choices.ts';
import { resolveRef } from './content.ts';

export interface OwedGift {
  /** Booking key: `<slot prefix>.<gift key>` */
  key: string;
  level: number;
  name: LocalizedText;
  coins: Readonly<Record<string, number>>;
  items: readonly { ref: string; quantity: number }[];
  xp: number;
}

/** Levels up to `level` at which a gift is owed: the first of its scope, or with `each` every one */
export function giftLevels(gift: ActiveGift['grant'], level: number): number[] {
  const from = gift.at?.from ?? 1;
  const to = Math.min(gift.at?.to ?? 20, level);
  if (from > to) return [];
  return gift.each ? Array.from({ length: to - from + 1 }, (_, index) => from + index) : [from];
}

/** Everything the build owes up to its level, by level */
export function owedGifts(resolved: ResolvedBuild): OwedGift[] {
  const owed: OwedGift[] = [];
  const seen = new Set<string>();
  for (const { grant, key } of resolved.gifts) {
    for (const level of giftLevels(grant, resolved.build.level)) {
      const id = giftId(key, level);
      if (seen.has(id)) continue;
      seen.add(id);
      owed.push({ key, level, name: grant.name, coins: { ...(grant.coins ?? {}) }, items: ledgerItems(grant.items ?? []), xp: grant.xp ?? 0 });
    }
  }
  return owed.sort((a, b) => a.level - b.level || a.key.localeCompare(b.key));
}

/** Items as the inventory ledger names them: a slug becomes `srd:item:<slug>`, campaign references stay */
function ledgerItems(items: readonly { ref: string; quantity: number }[]): { ref: string; quantity: number }[] {
  return items.flatMap((item) => {
    const ref = resolveRef('item', item.ref);
    return ref ? [{ ref, quantity: item.quantity }] : [];
  });
}

/** One booking: a gift at a level */
export const giftId = (key: string, level: number): string => `${key}@${level}`;

/** The owed gift a booking names, if the build owes it */
export const owedGift = (resolved: ResolvedBuild, key: string, level: number): OwedGift | undefined =>
  owedGifts(resolved).find((gift) => gift.key === key && gift.level === level);
