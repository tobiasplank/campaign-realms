/**
 * Experience points of a distribution (documentation/rules/inventory.md):
 * everything they need is read before anything is stored, and one amount
 * keeps the id of its ledger entry in every try, so a try whose answer got
 * lost never counts twice. Only the distribution page needs it.
 */
import { wasRefused } from '../api/refused';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { addLedgerEntry } from './advancements';
import { loadLedger, notifyAdvancement, type OpenLedger } from './advancementStore';
import { entryIdOf, type Sending } from './distributionSending';
import type { CampaignKeys } from './keys';
import { awardInLedger, awardLevels } from './trustedEntries';

export interface Award {
  /** Character ids by the amount they get or lose */
  byAmount: ReadonlyMap<number, readonly string[]>;
  ledger: OpenLedger;
  levels: ReadonlyMap<string, number>;
}

/** The ledger can't be used: with a `handle` it can be read, but no DM stands for what a former member wrote in it */
export class LedgerWaitsError extends Error {
  constructor(readonly handle: OpenLedger['handle']) {
    super('ledger unreadable');
    this.name = 'LedgerWaitsError';
  }
}

/** Null without experience points; fails with `LevelUnknownError` where nobody can tell where a character starts */
export async function prepareAward(campaignId: string, keys: CampaignKeys, identity: Identity, xp: Readonly<Record<string, number>>, levelOf: (characterId: string) => number | undefined): Promise<Award | null> {
  const byAmount = new Map<number, string[]>();
  for (const [id, amount] of Object.entries(xp)) if (amount !== 0) byAmount.set(amount, [...(byAmount.get(amount) ?? []), id]);
  if (byAmount.size === 0) return null;
  const ledger = await loadLedger(campaignId, keys, identity);
  if (ledger.unreadable) throw new LedgerWaitsError(ledger.handle);
  return { byAmount, ledger, levels: await awardLevels(campaignId, keys, ledger, new Map([...byAmount.values()].flat().map((id) => [id, levelOf(id)]))) };
}

/**
 * Stores the award and tells who gained. The attempt counts as stored from
 * then on; it stays open when it surely didn't arrive, so a changed amount
 * counts. One that is stored already changes nothing and only tells.
 */
export async function storeAward(campaignId: string, keys: CampaignKeys, identity: Identity, { byAmount, ledger, levels }: Award, reason: string, attempt: Sending<unknown>): Promise<void> {
  const idOf = (amount: number) => entryIdOf(attempt, `xp:${amount}`, uuidV7);
  const at = new Date().toISOString();
  try {
    await awardInLedger(campaignId, keys, identity, ledger, levels, (current, startXp) =>
      [...byAmount].reduce((next, [amount, characters]) => addLedgerEntry(next, { id: idOf(amount), at, by: identity.userId, kind: 'xp', characters: [...characters], amount, reason }, startXp), current),
    );
  } catch (err) {
    // Only the answer may have got lost: the ledger tells
    const stored = await loadLedger(campaignId, keys, identity).catch(() => null);
    const ids = new Set(stored?.ledger.log.map(({ id }) => id));
    if (![...byAmount.keys()].every((amount) => ids.has(idOf(amount)))) {
      if (attempt.state !== 'stored') attempt.state = stored || wasRefused(err) ? 'open' : 'unclear';
      throw err;
    }
  }
  attempt.state = 'stored';
  const gained = [...byAmount].flatMap(([amount, characters]) => (amount > 0 ? characters : []));
  if (gained.length > 0) void notifyAdvancement(campaignId, 'xp_awarded', gained);
}

/** Looks whether an unclear attempt arrived; throws where nobody can tell */
export async function settleAward(campaignId: string, keys: CampaignKeys, identity: Identity, attempt: Sending<unknown>): Promise<void> {
  const { ledger, handle, unreadable } = await loadLedger(campaignId, keys, identity);
  if (unreadable) throw new LedgerWaitsError(handle);
  const ids = new Set(Object.values(attempt.entryIds));
  attempt.state = ledger.log.some(({ id }) => ids.has(id)) ? 'stored' : 'open';
}
