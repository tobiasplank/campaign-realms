/**
 * The other sides of transfers whose author deleted their account (plan
 * documentation/20261225_plan_account_deletion.md, section 9). A sheet loads
 * only its own entries, but a DM confirms a transfer with every side, so they
 * must see them all. A file of its own, because only a DM's page with such
 * entries needs it.
 */
import type { CampaignKeys } from '../campaign/keys';
import { fetchInventory, openInventory, unconfirmedOf, type OpenedEntry } from '../campaign/inventoryStore';
import { fetchConfirmations } from './confirm';
import { CONFIRM_GROUPS } from './rows';

const PARTY = 'party:';

/** The entries, each transfer followed by its sides that were missing and that this DM can read */
export async function withOtherSides(campaignId: string, entries: readonly OpenedEntry[], keys: CampaignKeys): Promise<OpenedEntry[]> {
  const own = new Set(entries.map(({ entry }) => entry.id));
  const ids = entries.filter(({ entry }) => entry.distributionId).map(({ entry }) => entry.id);
  const holderOf = new Map<string, string>();
  for (let from = 0; from < ids.length; from += CONFIRM_GROUPS) {
    const { rows } = await fetchConfirmations(campaignId, ids.slice(from, from + CONFIRM_GROUPS));
    for (const row of rows) if (row.target === 'entry' && row.holder && !own.has(row.id)) holderOf.set(row.id, row.holder);
  }
  if (holderOf.size === 0) return [...entries];
  const holders = [...new Set(holderOf.values())];
  const parties = holders.flatMap((holder) => (holder.startsWith(PARTY) ? [holder.slice(PARTY.length)] : []));
  const response = await fetchInventory(campaignId, holders.filter((holder) => !holder.startsWith(PARTY)), parties);
  const missing = { ...response, entries: response.entries.filter((entry) => holderOf.has(entry.id)) };
  const others = unconfirmedOf((await openInventory(campaignId, missing, { kind: 'dm', keys })).unread);
  return entries.flatMap((opened) => {
    const { id, distributionId } = opened.entry;
    // Two sides on one sheet: the others follow the last of them
    const last = distributionId && entries.findLast(({ entry }) => entry.distributionId === distributionId)?.entry.id === id;
    return last ? [opened, ...others.filter(({ entry }) => entry.distributionId === distributionId)] : [opened];
  });
}
