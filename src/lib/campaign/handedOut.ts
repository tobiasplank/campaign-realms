/**
 * What characters were given after a fight, summed up for each (redesign,
 * stage 7): their shares of the first distribution of a DM role since its end,
 * no trades, shops or repairs. Which distribution belongs to the fight only DM
 * roles can read; later ones (the reward of a quest) are left out. Experience
 * points stand in the campaign's ledger, under the reason of the distribution.
 */
import type { LedgerEntry } from './advancements';
import { INVENTORY_LIMITS, isEmptyLine, sumLines, type TransferLine } from './inventory';
import type { OpenedEntry } from './inventoryStore';

/** The shares of the first distribution since then */
function firstShares(entries: readonly OpenedEntry[], characterIds: readonly string[], since: string): OpenedEntry[] {
  const from = Date.parse(since);
  const shares = entries.filter(
    ({ entry, change }) => entry.characterId !== null && characterIds.includes(entry.characterId) && entry.authorRole === 'dm' && entry.status === 'applied' && entry.distributionId !== null && change.kind === undefined && Date.parse(entry.createdAt) >= from,
  );
  const first = shares.reduce<OpenedEntry | null>((found, item) => (found && Date.parse(found.entry.createdAt) <= Date.parse(item.entry.createdAt) ? found : item), null)?.entry.distributionId;
  return shares.filter(({ entry }) => entry.distributionId === first);
}

export function handedOutAfter(entries: readonly OpenedEntry[], characterIds: readonly string[], since: string): Map<string, TransferLine> {
  const shares = firstShares(entries, characterIds, since);
  return new Map(
    characterIds.flatMap((id): [string, TransferLine][] => {
      const line = sumLines(shares.filter(({ entry }) => entry.characterId === id).map(({ change }) => change));
      return isEmptyLine(line) ? [] : [[id, line]];
    }),
  );
}

/**
 * Experience points the characters really got with it. The award carries the
 * reason of the distribution; one of points alone the title of the fight,
 * which the page suggests. Under any other reason nobody can tell whether it
 * belongs to the fight, so nothing is said.
 */
export function xpHandedOutAfter(log: readonly LedgerEntry[], entries: readonly OpenedEntry[], characterIds: readonly string[], since: string, title: string): Map<string, number> {
  const from = Date.parse(since);
  const share = firstShares(entries, characterIds, since)[0];
  const reason = share ? share.change.reason : title.slice(0, INVENTORY_LIMITS.reason).trim();
  if (!share && !reason) return new Map();
  // What players entered themselves answers a request
  const awards = log.filter((entry) => entry.kind === 'xp' && entry.request === undefined && entry.amount > 0 && entry.reason === reason && Date.parse(entry.at) >= from);
  // One award stores its amounts at the same moment
  const first = Math.min(...awards.map((entry) => Date.parse(entry.at)));
  const own = awards.filter((entry) => Date.parse(entry.at) === first);
  return new Map(characterIds.flatMap((id) => own.filter((entry) => entry.characters.includes(id)).map((entry): [string, number] => [id, entry.amount])));
}
