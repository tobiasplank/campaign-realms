/**
 * What a distribution does to the items of one holder, line by line
 * (feedback of the session on 2026-12-29): count before and after, for the
 * cards that show it while a DM still chooses. Pure functions.
 */
import { withDefaultCondition, type HeldItem, type Holdings, type ItemChange } from './inventory';

export interface ItemShare {
  key: string;
  item: ItemChange;
  /** What comes on top, below zero what goes away */
  amount: number;
  /** Pieces now and afterwards; null where the holdings can't be read */
  before: number | null;
  after: number | null;
  /** More would go than there is */
  short: boolean;
}

/** Rules items by reference and condition; text items by name, because a typed name takes from all of them */
const lineKey = (item: HeldItem | ItemChange): string => `${'ref' in item ? `ref:${item.ref}` : `name:${item.name.toLocaleLowerCase()}`}|${item.condition ?? ''}`;

/** The line of `itemShares` a change belongs to */
export const shareKey = (item: ItemChange, defaultCondition: string | null = null): string => lineKey(withDefaultCondition(defaultCondition)(item));

/** `defaultCondition` as in `applyInventoryChanges`: the stage of lines without one */
export function itemShares(held: Pick<Holdings, 'items'> | null, changes: readonly ItemChange[], defaultCondition: string | null = null): ItemShare[] {
  const stage = withDefaultCondition(defaultCondition);
  const lines = new Map<string, { item: ItemChange; amount: number }>();
  for (const raw of changes) {
    const item = stage(raw);
    const key = lineKey(item);
    const line = lines.get(key);
    lines.set(key, { item: line?.item ?? item, amount: (line?.amount ?? 0) + item.quantity });
  }
  const counts = new Map<string, number>();
  for (const raw of held?.items ?? []) {
    const key = lineKey(stage(raw));
    counts.set(key, (counts.get(key) ?? 0) + raw.quantity);
  }
  return [...lines].map(([key, { item, amount }]) => {
    if (!held) return { key, item, amount, before: null, after: null, short: false };
    const before = counts.get(key) ?? 0;
    return { key, item, amount, before, after: Math.max(0, before + amount), short: before + amount < 0 };
  });
}
