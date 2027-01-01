/**
 * Keeps ties (ties.ts) where their readers allow: when an organization or
 * place becomes hidden, or an entry itself, the row every member reads stops
 * naming it; when it is opened up, the tie returns. A secret membership stays
 * with the DM roles. The link the entry itself names (`mirrorOf`) follows the
 * row every member reads. Runs like reconcileLinks.ts, after it: only in browsers
 * of DM roles, every write names the version it read, and a second run finds
 * nothing to do.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { ContentRequestError, fetchCampaignContent, fetchContentOutline, type ContentOutline } from '../campaignContent/client';
import { isDue, leavesAlone, playersRead } from '../campaignContent/runs';
import { contentVisibility, nodeRows, openWorldNodes, type WorldNode } from './index';
import { saveWorldNode } from './saving';
import type { LinksRun } from './reconcileLinks';
import type { OnHiding, VisibilityOf } from './links';
import { ownWritesDone } from './ownWrites';
import { digestOf, settledStates } from './settled';
import { openTies, tiesInRows, type TiesRow } from './tieRows';
import { storeTies, tiesSettled, type StoreTiesInput } from './tieSaving';
import { hasTies, hiddenRanks, mergeTies, mirrorOf, NO_TIES, splitTies } from './ties';

const settledState = settledStates('world-ties');
const TRIES = 3;

export interface MisplacedTies extends Omit<StoreTiesInput, 'campaignId'> {
  /** The entry; undefined for a player character */
  node?: WorldNode;
}

/** Rows whose ties stand elsewhere than they should. Rows of an entry that is gone or closed to these keys are left alone. */
export function misplacedTies(nodes: readonly WorldNode[], characters: readonly Omit<MisplacedTies, 'split' | 'node'>[], visibilityOf: VisibilityOf): MisplacedTies[] {
  const bearers = [...nodes, ...characters.map(({ rows }) => ({ visibility: 'party' as const, ties: mergeTies(rows ? tiesInRows(rows) : []) }))];
  const ofEntries = nodes.flatMap((node): MisplacedTies[] => {
    const { tieRows: rows, tiesWithout: without } = node;
    if (!rows) return [];
    const stored = mergeTies([...rows.party.map((row) => row.ties), without ?? NO_TIES]);
    // A place has none any more
    const split = splitTies(node.visibility, node.ties ?? NO_TIES, stored, visibilityOf, hiddenRanks(node, node.visibility === 'gm' ? [] : bearers));
    return [{ of: { kind: 'world', id: node.id }, rows, split, node, hidden: node.visibility === 'gm', ...(without ? { without } : {}) }];
  });
  const ofCharacters = characters.map((entry): MisplacedTies => {
    const { party = [] } = entry.rows ?? {};
    return { ...entry, split: splitTies('party', mergeTies(entry.rows ? tiesInRows(entry.rows) : []), mergeTies(party.map((row) => row.ties)), visibilityOf) };
  });
  return [...ofEntries, ...ofCharacters].filter((entry) => {
    const parts = partsOf(entry);
    if (isDue(parts, null, false)) return !tiesSettled(entry) || misnamed(entry);
    // Nobody stands for one of them: only what players must not read goes
    return (entry.rows?.party ?? []).some((row) => isDue(parts, row.handle, says(row, entry)));
  });
}

/** Every row a run would store something of */
const partsOf = ({ node, rows }: Pick<MisplacedTies, 'node' | 'rows'>) => nodeRows(node ?? { tieRows: rows });

/** Whether a row every member reads tells what only DM roles may know */
function says({ ties }: TiesRow, { split: { open }, hidden, node }: MisplacedTies): boolean {
  if (hidden || node?.handle?.withheld) return true;
  const members = new Map(open.member.map((entry) => [entry.id, entry.rank]));
  return (
    ties.places.some((id) => !open.places.includes(id)) ||
    (ties.partOf !== null && ties.partOf !== open.partOf) ||
    ties.member.some(({ id, rank }) => !members.has(id) || (rank !== undefined && rank !== members.get(id))) ||
    ties.ranks.some((rank) => !open.ranks.includes(rank))
  );
}

/** Whether the run leaves the ties alone; what players must not read they lose at once all the same */
async function leftAlone(entry: MisplacedTies): Promise<boolean> {
  const parts = partsOf(entry);
  if (!(await leavesAlone(parts, null, null))) return false;
  for (const row of entry.rows?.party ?? []) await leavesAlone(parts, row.handle, says(row, entry) ? 'hide' : null);
  return true;
}

/** The entry itself names something else than what its readers find first: that was hidden or opened, or a save stopped between the two */
const misnamed = ({ node, split }: MisplacedTies): boolean => node?.visibility === 'party' && hasTies(node.payload.type) && mirrorOf(split.open, { parentId: node.payload.parentId, ties: node.ties ?? NO_TIES }) !== node.payload.parentId;

const stateOf = (outline: readonly ContentOutline[], ties: readonly ContentOutline[]): string =>
  [...outline.filter((row) => row.kind === 'world'), ...ties]
    .map((row) => `${row.id}${row.withheld ? 'w' : row.visibility[0]}`)
    .sort()
    .join();

/** DM roles: the whole run */
export async function reconcileWorldTies(campaignId: string, keys: CampaignKeys, identity: Identity, onHiding?: OnHiding): Promise<LinksRun> {
  const run: LinksRun = { stored: 0, failed: [] };
  await ownWritesDone();
  for (let left = TRIES; left > 0; left--) {
    let next: LinksRun;
    try {
      next = await runOnce(campaignId, keys, identity, onHiding);
    } catch (err) {
      // Reading failed too: what is known to have failed is still told
      if (run.failed.length === 0) throw err;
      break;
    }
    run.stored += next.stored;
    run.failed = next.failed;
    if (run.failed.length === 0) break;
  }
  return run;
}

async function runOnce(campaignId: string, keys: CampaignKeys, identity: Identity, onHiding?: OnHiding): Promise<LinksRun> {
  const run: LinksRun = { stored: 0, failed: [] };
  const tieRows = await fetchContentOutline(campaignId, 'world_ties');
  if (tieRows.length === 0) return run;
  const outline = await fetchContentOutline(campaignId);
  const state = await digestOf(stateOf(outline, tieRows));
  // Whether somebody confirmed a row taken from the players since shows only inside it
  const waiting = tieRows.some((row) => row.withheld);
  if (!waiting && settledState.matches(campaignId, state)) return run;
  settledState.set(campaignId, null);

  const { nodes, complete, whole: allLinks } = await openWorldNodes(campaignId, keys, identity);
  const { bySubject, whole } = await openTies(await fetchCampaignContent(campaignId, ['world_ties']), keys, identity);
  // Ties or links these keys don't open yet: nobody knows whose they are, so nothing moves
  if (!whole || !allLinks) return run;
  const characters = [...bySubject].flatMap(([key, rows]) => (key.startsWith('character:') ? [{ of: { kind: 'character' as const, id: key.slice('character:'.length) }, rows }] : []));
  const known = new Map(outline.map((row) => [row.id, row.visibility]));
  if (misplacedTies(nodes, characters, (id) => known.get(id)).length === 0) {
    if (complete) settledState.set(campaignId, state);
    return run;
  }
  // The shared outline may be a minute old; before anything is written, ask again
  const fresh = await contentVisibility(campaignId);
  const visibilityOf: VisibilityOf = (id) => fresh.get(id);
  const wrong = misplacedTies(nodes, characters, visibilityOf);
  const nameOf = ({ node }: MisplacedTies) => node?.payload.title ?? '';
  onHiding?.(wrong.filter((entry) => (entry.rows?.party ?? []).some((row) => playersRead(row.handle)) && !tiesSettled({ ...entry, rows: { party: entry.rows?.party ?? [], gm: [] }, split: { open: entry.split.open, hidden: NO_TIES } })).map(nameOf));
  for (const entry of wrong) {
    const { node, ...input } = entry;
    if (node && fresh.get(node.id) !== node.visibility) continue;
    try {
      if (await leftAlone(entry)) continue;
      if (node && misnamed(entry)) await saveWorldNode({ ...inputOf(campaignId, node), ties: node.ties }, node, keys, identity, { readers: 'silent', visibilityOf, isHiddenRank: (rank) => ![...entry.split.open.ranks, ...(entry.split.hidden.shownRanks ?? [])].includes(rank) });
      else await storeTies({ campaignId, ...input }, keys, identity);
      run.stored++;
    } catch (err) {
      // One entry never keeps the others from being brought in line
      console.error('[world] Bringing the ties of an entry in line failed:', err instanceof ContentRequestError ? err.status : 'unknown');
      run.failed.push(nameOf(entry));
    }
  }
  return run;
}

const inputOf = (campaignId: string, { visibility, payload: { title, type, parentId, summary, wikiId } }: WorldNode) => ({ campaignId, title, type, parentId, summary, wikiId, visibility: visibility === 'gm' ? ('gm' as const) : ('party' as const) });
