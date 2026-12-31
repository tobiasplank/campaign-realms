/**
 * What an entry of the world register shows beside its linked article (plan
 * documentation/20261224_plan_world_tree.md, phase 1): one picture and the
 * organizations it belongs to, the same wherever the entry stands. Pure; the
 * caller hands over the article only when the reader can open it.
 */
import type { WikiImage } from '../wiki/imagePayload';
import type { WikiPayload } from '../wiki/entry';
import type { WorldGraph, WorldNode } from './index';

type Article = Pick<WikiPayload, 'gallery' | 'links' | 'rank'>;

/**
 * The first image of the article's gallery that all its readers see. Secret
 * images and their veils never count, also not for DM roles: they would
 * otherwise see another picture than the players. Without one, the entry's own.
 */
export function shownPicture(node: { payload: Pick<WorldNode['payload'], 'image'> }, article: Article | null): WikiImage | null {
  for (const slot of article?.gallery ?? []) if (slot.kind === 'image' && !slot.secret) return slot.image;
  return node.payload.image ?? null;
}

export interface ShownMembership {
  group: WorldNode;
  rank?: string;
  /** Only DM roles know of it: a secret membership, or an organization kept for them */
  gmOnly: boolean;
}

/** The organizations it belongs to, each once, only what the reader can open: its own ties first, then those only its article names */
export function shownMemberships(node: Pick<WorldNode, 'id' | 'payload' | 'ties'>, article: Article | null, graph: Pick<WorldGraph, 'byId' | 'byWikiId'>): ShownMembership[] {
  const shown = new Map<string, ShownMembership>();
  const add = (group: WorldNode | undefined, rank?: string, secret = false) => {
    if (!group || group.id === node.id || shown.has(group.id)) return;
    shown.set(group.id, { group, ...(rank ? { rank } : {}), gmOnly: secret || group.visibility === 'gm' });
  };
  for (const { id, rank, secret } of node.ties?.member ?? []) add(graph.byId.get(id), rank, secret);
  const ofArticle = article?.links.memberOf ?? [];
  // An article names one rank for all of them
  for (const id of ofArticle) add(graph.byWikiId.get(id), ofArticle.length === 1 ? article?.rank : undefined);
  for (const id of node.payload.memberOf ?? []) add(graph.byId.get(id));
  return [...shown.values()];
}

/** The places it is at, the seat first; only what the reader can open */
export function shownPlaces({ ties }: Pick<WorldNode, 'ties'>, graph: Pick<WorldGraph, 'byId'>): WorldNode[] {
  const { places = [], seat = null } = ties ?? {};
  return [...new Set([...(seat ? [seat] : []), ...places])].flatMap((id) => graph.byId.get(id) ?? []);
}
