/**
 * Keeps the links of world register entries where their readers allow
 * (links.ts): when a place or a codex article becomes hidden, entries for
 * every member stop naming it; when it is opened up, the link returns. Also
 * brings entries in line that were stored before hidden links existed.
 *
 * Runs in the browser of DM roles (`AudienceAutomat`). It touches only
 * entries whose links stand in the wrong place, every write names the version
 * it read, and a second run finds nothing to do. Who reads a target comes
 * from the outline, so a target that can't be opened is never mistaken for
 * a deleted one; a target without a row is left alone. An entry nobody
 * decided on yet is not only kept from naming its hidden article, it closes
 * with it (`followsArticle`).
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { ContentRequestError, fetchContentOutline, type ContentOutline } from '../campaignContent/client';
import { isDue, leavesAlone, playersRead } from '../campaignContent/runs';
import { contentVisibility, nodeRows, openWorldNodes, type WorldNode } from './index';
import { closeWithArticle, followsArticle, isScattered, storeWorldNode } from './saving';
import { ownWritesDone } from './ownWrites';
import { digestOf, settledStates } from './settled';
import { LINK_FIELDS, NO_LINKS, sameLinks, splitLinks, stillNamed, type OnHiding, type SplitLinks, type VisibilityOf } from './links';

export interface MisplacedLinks {
  node: WorldNode;
  split: SplitLinks;
}

/** Entries whose links stand elsewhere than they should */
export function misplacedLinks(nodes: readonly WorldNode[], visibilityOf: VisibilityOf): MisplacedLinks[] {
  return nodes.flatMap((node) => {
    if (!node.stored || !node.handle) return [];
    const split = splitLinks(node.visibility, node.payload, node.stored, visibilityOf);
    const inPlace = !node.handle.withheld && !isScattered(node.links) && sameLinks(split.open, node.stored) && sameLinks(split.hidden, node.links ?? NO_LINKS);
    return !inPlace && isDue(nodeRows(node), node.handle, stillNamed(LINK_FIELDS, split.hidden, node.stored)) ? [{ node, split }] : [];
  });
}

/** Everything that decides where links belong: links themselves change only through `saveWorldNode`, which places them */
const stateOf = (outline: readonly ContentOutline[]): string =>
  outline
    .filter((row) => row.kind === 'world' || row.kind === 'wiki' || row.kind === 'world_secret')
    .map((row) => `${row.id}${row.withheld ? 'w' : row.visibility[0]}`)
    .sort()
    .join();

const settledState = settledStates('world-links');

/** Another DM may have changed an entry or its row meanwhile; a refused write drops what the page holds, so the next try reads anew */
const TRIES = 3;

export interface LinksRun {
  /** How many entries were stored */
  stored: number;
  /** Titles of entries that still name something hidden, or don't show it again, because storing failed */
  failed: string[];
}

/** DM roles: the whole run */
export async function reconcileWorldLinks(campaignId: string, keys: CampaignKeys, identity: Identity, onHiding?: OnHiding): Promise<LinksRun> {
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
  const nothing: LinksRun = { stored: 0, failed: [] };
  const outline = await fetchContentOutline(campaignId);
  const shown = outline.some((row) => row.kind === 'world' && row.visibility !== 'gm');
  const hidden = outline.some((row) => row.kind === 'world_secret' || (row.visibility === 'gm' && row.kind === 'world') || (row.visibility !== 'party' && row.kind === 'wiki'));
  if (!shown || !(hidden || outline.some((row) => row.kind === 'world' && row.withheld))) return nothing;
  const state = await digestOf(stateOf(outline));
  // Whether somebody confirmed an entry taken from the players since shows only inside it
  const waiting = outline.some((row) => row.kind === 'world' && row.withheld);
  if (!waiting && settledState.matches(campaignId, state)) return nothing;
  settledState.set(campaignId, null);

  const { nodes, complete, whole } = await openWorldNodes(campaignId, keys, identity);
  // Hidden links these keys don't open yet: nobody knows whose they are, so nothing moves
  if (!whole) return nothing;
  const known = new Map(outline.map((row) => [row.id, row.visibility]));
  const isWrong = (visibilityOf: VisibilityOf) => misplacedLinks(nodes, visibilityOf).length > 0 || nodes.some((node) => followsArticle(node, visibilityOf));
  if (!isWrong((id) => known.get(id))) {
    // An entry that did not open may still name something hidden: look again next time
    if (complete) settledState.set(campaignId, state);
    return nothing;
  }
  // The shared outline may be a minute old; before anything is written, ask again
  const fresh = await contentVisibility(campaignId);
  const run: LinksRun = { stored: 0, failed: [] };
  const undecided = nodes.filter((node) => followsArticle(node, (id) => fresh.get(id)));
  const wrong = misplacedLinks(nodes, (id) => fresh.get(id)).filter(({ node }) => !undecided.includes(node));
  const read = ({ handle }: WorldNode) => !!handle && playersRead(handle);
  onHiding?.([...undecided.filter(read).map(({ payload }) => payload.title), ...wrong.flatMap(({ node, split }) => (read(node) && stillNamed(LINK_FIELDS, split.hidden, node.stored) ? [node.payload.title] : []))]);
  for (const { node, split } of [...undecided.map((node) => ({ node, split: null })), ...wrong]) {
    if (fresh.get(node.id) !== node.visibility) continue;
    try {
      if (await leavesAlone(nodeRows(node), node.handle, 'hide')) continue;
      if (split) await storeWorldNode(campaignId, node.id, node.visibility === 'gm' ? 'gm' : 'party', node.payload, split, node, keys, identity);
      else await closeWithArticle(campaignId, node, keys, identity);
      run.stored++;
    } catch (err) {
      // One entry never keeps the others from being brought in line
      console.error('[world] Bringing the links of an entry in line failed:', err instanceof ContentRequestError ? err.status : 'unknown');
      run.failed.push(node.payload.title);
    }
  }
  return run;
}
