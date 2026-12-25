/**
 * Players ask for real items (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 6): the request (kind
 * `ask`) never counts, the DM role's answer (kind `answer`) does. The
 * database stores the answer in the step that closes the request, and the
 * answer's id follows from the request's, so nothing is given twice.
 */
import { addPurses, currencyOf, defaultCurrencyBook, purseValue, STANDARD_CURRENCY, takeFromPurse, type CurrencyBook, type Purse } from './currency';
import { copperToCoins, countingId, itemKey, textMark, type HeldItem, type InventoryChange, type ItemChange } from './inventory';
import type { ChangeDraft, OpenedEntry } from './inventoryStore';
import type { TextItem } from './textReplace';

/** What the player would like: an item, or words the DM role finds one for */
export type Wish = { ref: string } | { name: string };

export interface ItemRequest {
  distributionId: string;
  characterId: string;
  /** Id of the request, which the answer names */
  id: string;
  wish: ItemChange;
  /** The text item it should replace */
  from: ItemChange | null;
  message: string;
  createdAt: string;
}

/** `item`: the held text item the request starts from; all pieces of it are meant */
export function askDraft(id: string, characterId: string, wish: Wish, quantity: number, message: string, item: TextItem | null): ChangeDraft {
  const mark = item ? textMark(item) : '';
  const pieces = item?.quantity ?? quantity;
  return {
    id,
    characterId,
    coins: {},
    items: [{ ...wish, quantity: pieces }],
    reason: message.trim(),
    kind: 'ask',
    ...(item ? { from: { name: item.name, quantity: -pieces, ...(mark ? { mark } : {}), ...(item.condition ? { condition: item.condition } : {}) } } : {}),
  };
}

/** Requests a DM role has not decided yet, oldest first */
export const openItemRequests = (entries: readonly OpenedEntry[]): ItemRequest[] =>
  entries.flatMap(({ entry, change }) =>
    entry.status === 'pending' && entry.authorRole === 'owner' && entry.distributionId && entry.characterId && change.kind === 'ask'
      ? [{ distributionId: entry.distributionId, characterId: entry.characterId, id: change.id, wish: change.items[0], from: change.from ?? null, message: change.reason, createdAt: entry.createdAt }]
      : [],
  );

/** Id of the only answer that counts for the request `id` (another one than `undoIdOf`) */
export const answerIdOf = (id: string): string => `${id.slice(0, -1)}${(parseInt(id.slice(-1), 16) ^ 0x5).toString(16)}`;

/** The answer: `given` comes (null: a no), `payment` from `paymentOf` goes, and the text item it replaces */
export function answerDraft(request: ItemRequest, given: ItemChange | null, payment: Purse, sentence: string): ChangeDraft {
  return {
    id: answerIdOf(request.id),
    characterId: request.characterId,
    coins: given ? payment : {},
    items: given ? [...(request.from ? [request.from] : []), given] : [],
    reason: sentence.trim(),
    kind: 'answer',
    request: request.id,
  };
}

/** The coins that go for `copper`, with change back; null when the purse does not hold that much */
export const paymentOf = (purse: Purse, copper: number, book: CurrencyBook): Purse | null => (copper <= 0 ? {} : takeFromPurse(purse, copperToCoins(copper, book), book));

/** What was paid in all, in copper pieces of the standard currency */
export function paidCopper(coins: Purse, book: CurrencyBook): number {
  const standard = currencyOf(book, STANDARD_CURRENCY) ?? defaultCurrencyBook().currencies[0];
  return Math.max(0, -purseValue(coins, standard));
}

/** Coins no open offer holds */
export function freeCoins(purse: Purse, entries: readonly OpenedEntry[], characterId: string): Purse {
  const offers = entries.filter(({ entry }) => entry.characterId === characterId && (entry.status === 'pending' || (entry.status === 'applied' && entry.checkState === 'waiting')));
  const given = offers.map(({ change }) => Object.fromEntries(Object.entries(change.coins).filter(([, count]) => count < 0)));
  return Object.fromEntries(Object.entries(addPurses(purse, ...given)).filter(([, count]) => count > 0));
}

/** How long the character sheet mentions an answer that was not dismissed */
export const ANSWER_NOTICE_MS = 14 * 24 * 60 * 60 * 1000;

export interface AnswerNotice {
  id: string;
  /** `other`: something else than asked for; `text`: only a text item */
  outcome: 'given' | 'other' | 'text' | 'declined';
  asked: ItemChange;
  given: ItemChange | null;
  /** What the coins changed by: the price goes, change may come back */
  coins: Purse;
  sentence: string;
  /** When the answer was written */
  at: string;
}

const contentOf = (item: HeldItem) => ('ref' in item ? item.ref.split('@')[0] : itemKey(item));

function outcomeOf(asked: ItemChange, given: ItemChange | undefined): AnswerNotice['outcome'] {
  if (!given) return 'declined';
  if ('name' in given) return 'text';
  // Left to the DM role: whatever it chose is what was asked for
  return 'name' in asked || contentOf(asked) === contentOf(given) ? 'given' : 'other';
}

/** Recent answers to requests of a character, latest first; `skipped`: counting ids of answers that did not count */
export function answerNotices(entries: readonly OpenedEntry[], characterId: string, skipped: ReadonlySet<string>, now: number): AnswerNotice[] {
  const asks = new Map<string, InventoryChange>(entries.flatMap(({ entry, change }) => (change.kind === 'ask' && entry.characterId === characterId ? [[change.id, change] as const] : [])));
  return entries
    .flatMap(({ entry, change }) => {
      const ask = change.kind === 'answer' && change.request ? asks.get(change.request) : undefined;
      if (!ask || entry.authorRole !== 'dm' || entry.characterId !== characterId || skipped.has(countingId(change)) || now - Date.parse(entry.createdAt) > ANSWER_NOTICE_MS) return [];
      const given = change.items.find((item) => item.quantity > 0);
      return [{ id: change.id, outcome: outcomeOf(ask.items[0], given), asked: ask.items[0], given: given ?? null, coins: change.coins, sentence: change.reason, at: entry.createdAt }];
    })
    .sort((a, b) => b.at.localeCompare(a.at));
}
