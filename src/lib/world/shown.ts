/**
 * What an entry of the world register shows beside its linked article (plan
 * documentation/20261224_plan_world_tree.md, phase 1): one picture and the
 * organizations it belongs to, the same wherever the entry stands. Pure; the
 * caller hands over the article only when the reader can open it.
 */
import type { WikiImage } from '../wiki/imagePayload';
import type { WikiPayload } from '../wiki/entry';
import type { WorldGraph, WorldNode } from './index';

type Article = Pick<WikiPayload, 'gallery' | 'links'>;

/**
 * The first image of the article's gallery that all its readers see. Secret
 * images and their veils never count, also not for DM roles: they would
 * otherwise see another picture than the players. Without one, the entry's own.
 */
export function shownPicture(node: { payload: Pick<WorldNode['payload'], 'image'> }, article: Article | null): WikiImage | null {
  for (const slot of article?.gallery ?? []) if (slot.kind === 'image' && !slot.secret) return slot.image;
  return node.payload.image ?? null;
}

/** Entries of the organizations it belongs to: those of the article first, each once, only what the reader can open */
export function shownMemberships(node: Pick<WorldNode, 'id' | 'payload'>, article: Article | null, graph: Pick<WorldGraph, 'byId' | 'byWikiId'>): WorldNode[] {
  const ofArticle = (article?.links.memberOf ?? []).map((id) => graph.byWikiId.get(id));
  const own = (node.payload.memberOf ?? []).map((id) => graph.byId.get(id));
  return [...new Set([...ofArticle, ...own])].filter((group): group is WorldNode => group !== undefined && group.id !== node.id);
}
