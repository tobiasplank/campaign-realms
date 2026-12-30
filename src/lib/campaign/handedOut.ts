/**
 * What DM roles handed out to characters since a moment, summed up for each
 * (redesign, stage 7): shares of a distribution, no trades, shops or repairs.
 */
import { isEmptyLine, sumLines, type TransferLine } from './inventory';
import type { OpenedEntry } from './inventoryStore';

export function handedOutSince(entries: readonly OpenedEntry[], characterIds: readonly string[], since: string): Map<string, TransferLine> {
  const from = Date.parse(since);
  return new Map(
    characterIds.flatMap((id): [string, TransferLine][] => {
      const given = entries.filter(
        ({ entry, change }) => entry.characterId === id && entry.authorRole === 'dm' && entry.status === 'applied' && entry.distributionId !== null && change.kind === undefined && Date.parse(entry.createdAt) >= from,
      );
      const line = sumLines(given.map(({ change }) => change));
      return isEmptyLine(line) ? [] : [[id, line]];
    }),
  );
}
