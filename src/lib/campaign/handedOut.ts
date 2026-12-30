/**
 * What characters were given after a fight, summed up for each (redesign,
 * stage 7): their shares of the first distribution of a DM role since its end,
 * no trades, shops or repairs. Which distribution belongs to the fight only DM
 * roles can read; later ones (the reward of a quest) are left out.
 */
import { isEmptyLine, sumLines, type TransferLine } from './inventory';
import type { OpenedEntry } from './inventoryStore';

export function handedOutAfter(entries: readonly OpenedEntry[], characterIds: readonly string[], since: string): Map<string, TransferLine> {
  const from = Date.parse(since);
  const shares = entries.filter(
    ({ entry, change }) => entry.characterId !== null && characterIds.includes(entry.characterId) && entry.authorRole === 'dm' && entry.status === 'applied' && entry.distributionId !== null && change.kind === undefined && Date.parse(entry.createdAt) >= from,
  );
  const first = shares.reduce<OpenedEntry | null>((found, item) => (found && Date.parse(found.entry.createdAt) <= Date.parse(item.entry.createdAt) ? found : item), null)?.entry.distributionId;
  return new Map(
    characterIds.flatMap((id): [string, TransferLine][] => {
      const line = sumLines(shares.filter(({ entry }) => entry.characterId === id && entry.distributionId === first).map(({ change }) => change));
      return isEmptyLine(line) ? [] : [[id, line]];
    }),
  );
}
