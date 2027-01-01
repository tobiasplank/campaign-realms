/** Writing the rows of ties (tieRows.ts reads them). */
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent } from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import type { VisibilityOf } from './links';
import { refused, writeKeyedRow } from './rows';
import { settledStates } from './settled';
import { NO_ROWS, type OpenTies, type TiesRow } from './tieRows';
import { mergeTies, NO_TIES, sameTies, splitTies, tiesPayload, tiesRowId, type SplitTies, type TieSubject, type WorldTies } from './ties';

export interface StoreTiesInput {
  campaignId: string;
  of: TieSubject;
  split: SplitTies;
  rows: OpenTies | undefined;
  /** What members read of it without a row: `parentId` as the entry names it (`tiesBefore`) */
  without?: WorldTies;
  /** Only DM roles know of it: then no row members read may stand, not even an empty one, since each names whose it is */
  hidden?: boolean;
}

/** Whether nothing has to be written */
const settled = (list: readonly TiesRow[], wanted: WorldTies, without: WorldTies): boolean =>
  list.length === 0 ? sameTies(wanted, NO_TIES) || sameTies(wanted, without) : list.every((row, index) => !row.rekey && !row.handle.withheld && sameTies(row.ties, index === 0 ? wanted : NO_TIES));

export const tiesSettled = ({ split, rows = NO_ROWS, without = NO_TIES, hidden = false }: Pick<StoreTiesInput, 'split' | 'rows' | 'without' | 'hidden'>): boolean =>
  (hidden ? rows.party.length === 0 : settled(rows.party, split.open, without)) && settled(rows.gm, split.hidden, NO_TIES);

/** Gone already is as good */
const remove = (campaignId: string, id: string): Promise<void> =>
  deleteCampaignContent(campaignId, id).catch((err: unknown) => {
    if (!(err instanceof ContentRequestError) || err.status !== 404) throw err;
  });

/** What stands in the first row but belongs into the second from now on, or the other way round */
const moving = (from: readonly TiesRow[], to: WorldTies): boolean => {
  const { places, partOf, member, ranks } = mergeTies(from.map((row) => row.ties));
  return ranks.some((rank) => to.ranks.includes(rank)) || places.some((id) => to.places.includes(id)) || (partOf !== null && partOf === to.partOf) || member.some(({ id }) => to.member.some((entry) => entry.id === id));
};

/**
 * Stores the ties of an entry or character in an order in which no
 * interruption loses one: a tie is written to its new row before it leaves
 * the old one, and the row for DM roles is always written first. Whoever
 * hides something writes that row in any case, so another DM who prepared the
 * same and is refused finds it changed.
 */
export async function storeTies({ campaignId, of, split: { open, hidden }, rows = NO_ROWS, without = NO_TIES, hidden: subjectHidden = false }: StoreTiesInput, keys: CampaignKeys, identity: Identity): Promise<void> {
  const dm = keys.keys.dm;
  if (!dm) throw new Error('keys-missing');
  // The outline doesn't tell what a row says: the automat looks again at once, not only when its last look has aged
  settledStates('world-ties').set(campaignId, null);
  const write = async (scope: 'party' | 'gm', ties: WorldTies, row: TiesRow | null): Promise<TiesRow> => ({
    ties,
    handle: await writeKeyedRow(campaignId, { kind: 'world_ties', visibility: scope, payload: tiesPayload(of, ties) }, row, () => tiesRowId(campaignId, of, scope, dm.key), keys, identity),
    rekey: false,
  });
  /** Into the row that counts, then the others are emptied; null when all of them say so already */
  const settle = async (scope: 'party' | 'gm', wanted: WorldTies, list: readonly TiesRow[], always = false): Promise<TiesRow | null> => {
    if (!always && settled(list, wanted, scope === 'party' ? without : NO_TIES)) return null;
    const row = await write(scope, wanted, list[0] ?? null);
    for (const other of list.slice(1)) if (!sameTies(other.ties, NO_TIES)) await write(scope, NO_TIES, other);
    return row;
  };

  // On its way to all members a tie stays with the DM roles until the other row holds it; then it is no secret any more
  const leaving = mergeTies(rows.gm.map((row) => row.ties));
  const opened = moving(rows.gm, open);
  const during = opened
    ? mergeTies([hidden, { ...NO_TIES, places: open.places.filter((id) => leaving.places.includes(id)), partOf: open.partOf === leaving.partOf ? open.partOf : null, member: open.member.filter(({ id }) => leaving.member.some((entry) => entry.id === id)), ranks: leaving.ranks }])
    : hidden;
  const first = await settle('gm', during, rows.gm, moving(rows.party, hidden));
  try {
    if (subjectHidden) for (const { handle } of rows.party) await remove(campaignId, handle.id);
    else await settle('party', open, rows.party);
  } catch (err) {
    // Somebody else changed what all members read: what it says now must not meet what was meant for ours
    if (first && refused(err)) await write('gm', leaving, first).catch((undoErr: unknown) => console.error('[world] Taking ties back failed:', undoErr instanceof Error ? undoErr.name : 'unknown'));
    throw err;
  }
  if (!opened || sameTies(during, hidden)) return;
  // Left over it changes nothing for members; the DM automat clears it (reconcileTies.ts)
  await write('gm', hidden, first ?? rows.gm[0] ?? null).catch((err: unknown) => console.error('[world] Clearing hidden ties failed:', err instanceof Error ? err.name : 'unknown'));
}

/** Stores the ties of a player character (DM roles); every member reads who a character is */
export async function saveCharacterTies(campaignId: string, characterId: string, ties: WorldTies, rows: OpenTies | undefined, visibilityOf: VisibilityOf, keys: CampaignKeys, identity: Identity): Promise<void> {
  const split = splitTies('party', ties, rows ? mergeTies(rows.party.map((row) => row.ties)) : null, visibilityOf);
  await storeTies({ campaignId, of: { kind: 'character', id: characterId }, split, rows }, keys, identity);
}
