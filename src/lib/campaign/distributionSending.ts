/**
 * A distribution on its way to the server: when the answer gets lost nobody
 * knows whether it is stored. The same one goes out again under the same ids
 * and counts once (`countingId`, `addLedgerEntry`); before a changed one goes
 * out the page looks whether the first is stored. Experience points
 * (distributionAward.ts) and coins with items each have an attempt of their
 * own. A member's deposit into a party storage goes the same way
 * (`sendPlan`).
 */
import { wasRefused } from '../api/refused';
import type { StoredInventoryEntry } from './inventoryWire';

export interface Sending<P> {
  /** What it hands out */
  plan: P;
  /** The id of each ledger entry */
  entryIds: Record<string, string>;
  /** `unclear`: an answer got lost, it may be stored */
  state: 'open' | 'unclear' | 'stored';
}

/** The attempt the next click sends: the last one while it hands out the same, otherwise a new one */
export function sendingOf<P>(last: Sending<P> | null, plan: P): Sending<P> {
  if (last && JSON.stringify(last.plan) === JSON.stringify(plan)) return last;
  return { plan, entryIds: {}, state: 'open' };
}

/** The id of an entry, the same in every try of this attempt */
export const entryIdOf = (sending: Sending<unknown>, holder: string, newId: () => string): string => (sending.entryIds[holder] ??= newId());

/** Key of the distribution's own id among the `entryIds`; the others stand by their holder */
export const DISTRIBUTION = 'distribution';

/** Whether the ledger holds coins and items of the attempt; its entries are stored together, so one of them is enough */
export function isInLedger(sending: Sending<unknown>, entries: readonly { entry: Pick<StoredInventoryEntry, 'authorId' | 'distributionId'>; change?: { id: string } }[], userId: string): boolean {
  const ids = new Set(Object.values(sending.entryIds));
  return entries.some(({ entry, change }) => entry.authorId === userId && ((entry.distributionId !== null && ids.has(entry.distributionId)) || (change !== undefined && ids.has(change.id))));
}

/** Whether the attempt is stored. An unclear one is looked for; `look` throws where nobody can tell, and it stays unclear */
export async function settle(sending: Sending<unknown>, look: () => Promise<boolean>): Promise<boolean> {
  if (sending.state === 'unclear') sending.state = (await look()) ? 'stored' : 'open';
  return sending.state === 'stored';
}

/** Sends coins and items unless they are stored already; false when `send` found that they can't go out */
export async function sendOnce(sending: Sending<unknown>, send: () => Promise<boolean>, look: () => Promise<boolean>): Promise<boolean> {
  if (sending.state === 'stored') return true;
  try {
    if (!(await send())) return false;
  } catch (err) {
    if (wasRefused(err)) throw err;
    sending.state = 'unclear';
    // Mostly the ledger tells right away
    if (!(await settle(sending, look).catch(() => false))) throw err;
  }
  sending.state = 'stored';
  return true;
}

/**
 * Sends `plan` from a form that is done once it arrived. An attempt before it
 * whose answer got lost is looked for first: the same one is then done, and
 * after another one that did arrive nothing goes out (false), so whoever
 * clicked decides anew. Null while nobody can tell whether it arrived; the
 * next click clears that up.
 */
export async function sendPlan<P>(held: { current: Sending<P> | null }, plan: P, send: (sending: Sending<P>) => Promise<unknown>, look: (sending: Sending<P>) => Promise<boolean>): Promise<boolean | null> {
  try {
    const last = held.current;
    if (last && (await settle(last, () => look(last)))) {
      held.current = null;
      return sendingOf(last, plan) === last;
    }
    const sending = sendingOf(last, plan);
    held.current = sending;
    await sendOnce(sending, () => send(sending).then(() => true), () => look(sending));
    held.current = null;
    return true;
  } catch (err) {
    if (held.current?.state !== 'unclear') throw err;
    console.error('[inventory] Nobody can tell yet whether it was stored:', err);
    return null;
  }
}
