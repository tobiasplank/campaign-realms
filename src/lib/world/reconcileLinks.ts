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
 * a deleted one; a target without a row is left alone.
 */
import type { CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { ContentRequestError, fetchContentOutline, type ContentOutline } from '../campaignContent/client';
import { contentVisibility, openWorldNodes, storeWorldNode, type WorldNode } from './index';
import { NO_LINKS, sameLinks, splitLinks, type SplitLinks, type VisibilityOf } from './links';

export interface MisplacedLinks {
  node: WorldNode;
  split: SplitLinks;
}

/** Entries whose links stand elsewhere than they should */
export function misplacedLinks(nodes: readonly WorldNode[], visibilityOf: VisibilityOf): MisplacedLinks[] {
  return nodes.flatMap((node) => {
    if (!node.stored || !node.handle) return [];
    const split = splitLinks(node.visibility, node.payload, node.stored, visibilityOf);
    return sameLinks(split.open, node.stored) && sameLinks(split.hidden, node.links ?? NO_LINKS) ? [] : [{ node, split }];
  });
}

/** Everything that decides where links belong: links themselves change only through `saveWorldNode`, which places them */
const stateOf = (outline: readonly ContentOutline[]): string =>
  outline
    .filter((row) => row.kind === 'world' || row.kind === 'wiki' || row.kind === 'world_secret')
    .map((row) => `${row.id}${row.visibility[0]}`)
    .sort()
    .join();

const SETTLED_PREFIX = 'campaign-realms.world-links.';
/** The outline shows no change of a link itself, so what another browser left half done is found by looking again now and then */
const SETTLED_MS = 600_000;

/** Digest of the state the last run of this tab found in order, so the next page opens no entry to learn it again */
const settledState = {
  matches(campaignId: string, digest: string): boolean {
    try {
      const [stored, at] = (sessionStorage.getItem(`${SETTLED_PREFIX}${campaignId}`) ?? '').split(' ');
      return stored === digest && Date.now() - Number(at) < SETTLED_MS;
    } catch {
      // sessionStorage can be blocked (privacy settings): then every page looks
      return false;
    }
  },
  /** null: something changed, so the state seen before counts no longer, even if it returns */
  set(campaignId: string, digest: string | null): void {
    try {
      if (digest) sessionStorage.setItem(`${SETTLED_PREFIX}${campaignId}`, `${digest} ${Date.now()}`);
      else sessionStorage.removeItem(`${SETTLED_PREFIX}${campaignId}`);
    } catch {
      // As above
    }
  },
};

async function digestOf(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** DM roles: the whole run. Returns how many entries were stored. */
export async function reconcileWorldLinks(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<number> {
  const outline = await fetchContentOutline(campaignId);
  const shown = outline.some((row) => row.kind === 'world' && row.visibility !== 'gm');
  const hidden = outline.some((row) => row.kind === 'world_secret' || (row.visibility === 'gm' && (row.kind === 'world' || row.kind === 'wiki')));
  if (!shown || !hidden) return 0;
  const state = await digestOf(stateOf(outline));
  if (settledState.matches(campaignId, state)) return 0;
  settledState.set(campaignId, null);

  const { nodes, complete, whole } = await openWorldNodes(campaignId, keys, identity);
  // Hidden links these keys don't open yet: nobody knows whose they are, so nothing moves
  if (!whole) return 0;
  const known = new Map(outline.map((row) => [row.id, row.visibility]));
  if (misplacedLinks(nodes, (id) => known.get(id)).length === 0) {
    // An entry that did not open may still name something hidden: look again next time
    if (complete) settledState.set(campaignId, state);
    return 0;
  }
  // The shared outline may be a minute old; before anything is written, ask again
  const fresh = await contentVisibility(campaignId);
  let stored = 0;
  for (const { node, split } of misplacedLinks(nodes, (id) => fresh.get(id))) {
    if (fresh.get(node.id) !== node.visibility) continue;
    try {
      await storeWorldNode(campaignId, node.id, node.visibility === 'gm' ? 'gm' : 'party', node.payload, split, node, keys, identity);
      stored++;
    } catch (err) {
      // Changed by somebody else meanwhile: their version stands, the next run looks again
      if (!(err instanceof ContentRequestError) || err.status !== 409) throw err;
    }
  }
  return stored;
}
