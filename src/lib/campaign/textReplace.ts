/**
 * Exchanging a text item for a real one (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 3). A DM role writes one
 * ledger entry of kind `replace`: the text item goes, the other one comes.
 * It counts only while the text item is held, so a second click, or a second
 * DM role at the same moment, changes nothing. Taking it back is an entry
 * with the lines turned around whose id follows from the first one, so it
 * counts once as well.
 */
import { countingId, itemKey, textDetails, textMark, type HeldItem, type InventoryChange, type ItemChange } from './inventory';
import type { ChangeDraft } from './inventoryStore';

export type TextItem = Extract<HeldItem, { name: string }>;
export type Holder = { characterId: string } | { partyId: string };

export const isTextItem = (item: HeldItem | ItemChange): item is TextItem => 'name' in item;

/** All pieces of the held text item become the rules or campaign item `ref` */
export function replaceDraft(id: string, holder: Holder, item: TextItem, ref: string): ChangeDraft {
  const mark = textMark(item);
  const stage = item.condition ? { condition: item.condition } : {};
  return {
    id,
    ...holder,
    coins: {},
    items: [{ name: item.name, quantity: -item.quantity, ...(mark ? { mark } : {}), ...stage }, { ref, quantity: item.quantity }],
    reason: '',
    kind: 'replace',
  };
}

/** Id of the entry that takes the exchange `id` back */
export const undoIdOf = (id: string): string => `${id.slice(0, -1)}${(parseInt(id.slice(-1), 16) ^ 0xf).toString(16)}`;

/** Takes an exchange back; `item` is the text item as it was held, with its details */
export function undoDraft(exchange: ChangeDraft, item: TextItem): ChangeDraft {
  const { id, coins, reason, kind, items, ...holder } = exchange;
  const came = items.find((line) => line.quantity > 0)!;
  const stage = item.condition ? { condition: item.condition } : {};
  return { id: undoIdOf(id), ...holder, coins, reason, kind, items: [{ ...came, quantity: -came.quantity }, { name: item.name, quantity: came.quantity, ...textDetails(item), ...stage }] };
}

/** What a text item was exchanged for, also in answer to a request, read from a stored change; null for everything else */
export function exchangeOf(change: InventoryChange): { from: ItemChange; to: ItemChange } | null {
  if (change.kind !== 'replace' && change.kind !== 'answer') return null;
  const from = change.items.find((item) => item.quantity < 0);
  const to = change.items.find((item) => item.quantity > 0);
  return from && to ? { from, to } : null;
}

/** Same name: identical apart from upper and lower case and spaces (section 4 of the plan) */
export const nameKey = (name: string): string => name.normalize('NFC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();

export interface HeldText {
  /** Ledger key of the holder: character id or `party:<id>` */
  holder: string;
  item: TextItem;
  /** Pieces of it are in an open offer: until it is decided nobody exchanges or removes the item */
  offered?: true;
  /** Open offers between characters that hold it; a DM role may end them */
  trades?: readonly string[];
}

/** Everyone else who carries a text item of the same name */
export const alsoHeld = (all: readonly HeldText[], one: HeldText): HeldText[] =>
  all.filter((other) => nameKey(other.item.name) === nameKey(one.item.name) && !(other.holder === one.holder && itemKey(other.item) === itemKey(one.item)));

/** How long the holder's sheet mentions an exchange that was not dismissed */
export const REPLACED_NOTICE_MS = 14 * 24 * 60 * 60 * 1000;

export interface ReplacedNotice {
  id: string;
  name: string;
  ref: string;
}

/** Recent exchanges in force, for the notice on the holder's sheet; `skipped`: counting ids of changes that did not count */
export function replacedNotices(changes: readonly InventoryChange[], skipped: ReadonlySet<string>, at: ReadonlyMap<string, string>, now: number): ReplacedNotice[] {
  const inForce = new Set(changes.map(countingId).filter((id) => !skipped.has(id)));
  return changes.flatMap((change) => {
    // An answer has a notice of its own (itemRequests.ts)
    const exchange = change.kind === 'replace' && inForce.has(countingId(change)) && !inForce.has(countingId({ ...change, id: undoIdOf(change.id) })) ? exchangeOf(change) : null;
    if (!exchange || !('name' in exchange.from) || !('ref' in exchange.to) || now - Date.parse(at.get(change.id) ?? '') > REPLACED_NOTICE_MS) return [];
    return [{ id: change.id, name: exchange.from.name, ref: exchange.to.ref }];
  });
}
