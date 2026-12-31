/**
 * What one distribution, exchange or transfer says in the log of the DM
 * roles (redesign step 19): its sides put together into as few sentences as
 * possible. Both sides of a handover become one, everyone who got the same
 * stands in one. The words come from the view.
 */
import type { Purse } from './currency';
import { itemKey, type ItemChange } from './inventory';

/** Coins and items that go or come, counted without a sign */
export interface Things {
  coins: Purse;
  items: ItemChange[];
}

export interface LedgerSide {
  /** Id of a character or NPC, or `party:<id>` */
  holder: string;
  coins: Purse;
  items: readonly ItemChange[];
}

export type LedgerLine =
  | { form: 'came' | 'went'; holders: string[]; things: Things }
  | { form: 'moved'; from: string; to: string; things: Things }
  | { form: 'swap'; holder: string; given: Things; received: Things }
  | { form: 'trade'; first: string; second: string; given: Things; received: Things }
  | { form: 'nothing'; holders: string[] };

const part = ({ coins, items }: LedgerSide, sign: 1 | -1): Things => ({
  coins: Object.fromEntries(Object.entries(coins).flatMap(([key, count]) => (count * sign > 0 ? [[key, count * sign]] : []))),
  items: items.flatMap((item) => (item.quantity * sign > 0 ? [{ ...item, quantity: item.quantity * sign }] : [])),
});
export const goesOf = (side: LedgerSide): Things => part(side, -1);
export const comesOf = (side: LedgerSide): Things => part(side, 1);
export const isNothing = ({ coins, items }: Things): boolean => Object.keys(coins).length === 0 && items.length === 0;

const signOf = ({ coins, items }: Things): string => JSON.stringify([Object.entries(coins).sort(([a], [b]) => a.localeCompare(b)), items.map((item) => `${itemKey(item)}*${item.quantity}`).sort()]);
const same = (a: Things, b: Things) => signOf(a) === signOf(b);

export function ledgerLines(sides: readonly LedgerSide[]): LedgerLine[] {
  const both = sides.map((side) => ({ holder: side.holder, goes: goesOf(side), comes: comesOf(side) }));
  if (both.length === 2) {
    const [first, second] = isNothing(both[0].goes) ? [both[1], both[0]] : both;
    if (same(first.goes, second.comes) && same(first.comes, second.goes)) {
      if (isNothing(first.goes)) return [{ form: 'nothing', holders: both.map(({ holder }) => holder) }];
      if (isNothing(first.comes)) return [{ form: 'moved', from: first.holder, to: second.holder, things: first.goes }];
      return [{ form: 'trade', first: first.holder, second: second.holder, given: first.goes, received: second.goes }];
    }
  }
  const lines: LedgerLine[] = [];
  for (const { holder, goes, comes } of both) {
    if (isNothing(goes) && isNothing(comes)) lines.push({ form: 'nothing', holders: [holder] });
    else if (!isNothing(goes) && !isNothing(comes)) lines.push({ form: 'swap', holder, given: goes, received: comes });
    else {
      const form = isNothing(goes) ? 'came' : 'went';
      const things = form === 'came' ? comes : goes;
      const alike = lines.find((line) => line.form === form && same(line.things, things));
      if (alike && 'holders' in alike) alike.holders.push(holder);
      else lines.push({ form, holders: [holder], things });
    }
  }
  return lines;
}
