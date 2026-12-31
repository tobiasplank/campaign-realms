/**
 * What an article keeps of its three links once it has an entry in the
 * register (places and organizations, stage 3): only what the entry can't
 * say. What of it is not for all readers of the article becomes a relation
 * for DM roles, which stands in a row of its own (wiki/secrets.ts).
 */
import { WIKI_LIMITS, type WikiLinks, type WikiRelation } from '../wiki/entry';
import { linksBeside, type Stand } from './articles';
import type { WikiArticle } from './hints';
import type { WorldGraph } from './index';

/** How the three links are called in the language of the page (`codex.entry`) */
export interface LinkWords {
  locatedIn: string;
  partOf: string;
  memberOf: string;
}

/** Whether readers of an article are not to know of `target`, by who reads each */
export const keptFrom = (readers: string, target: string | undefined): boolean => readers !== 'gm' && (target === 'gm' || (readers === 'party' && target === 'selected'));

const sameRelation = (a: WikiRelation, b: WikiRelation) => a.id === b.id && a.kind === b.kind && a.label === b.label && a.audience === b.audience;

/** Links to something the readers are not to know of as relations for DM roles; without room for them they stay where they are */
function hiddenApart(links: WikiLinks, isHidden: (articleId: string) => boolean, words: LinkWords): WikiLinks {
  const { relations = [], locatedIn, partOf, memberOf = [] } = links;
  const all: WikiRelation[] = [...relations];
  const apart = (id: string | undefined, label: string): boolean => {
    if (!id || !isHidden(id)) return false;
    const relation: WikiRelation = { id, kind: 'custom', label: label.slice(0, WIKI_LIMITS.label).trim(), audience: 'gm' };
    if (all.some((known) => sameRelation(known, relation))) return true;
    if (all.length >= WIKI_LIMITS.relations) return false;
    all.push(relation);
    return true;
  };
  const at = apart(locatedIn, words.locatedIn) ? undefined : locatedIn;
  const over = apart(partOf?.id, [words.partOf, ...(partOf?.rank ? [partOf.rank] : [])].join(', ')) ? undefined : partOf;
  const groups = memberOf.filter((id) => !apart(id, words.memberOf));
  return { ...(all.length > 0 ? { relations: all } : {}), ...(at ? { locatedIn: at } : {}), ...(over ? { partOf: over } : {}), ...(groups.length > 0 ? { memberOf: groups } : {}) };
}

/**
 * The links that stay in an article whose entry stands at `stand`: what the
 * register can't say, and for an article some players read (its entry is not
 * theirs) those whose target every member knows.
 */
export function linksToStore(article: WikiArticle, stand: Stand, graph: Pick<WorldGraph, 'byId' | 'byWikiId'>, visibilityOf: (articleId: string) => string | undefined, words: LinkWords): WikiLinks {
  const { relations } = article.payload.links;
  const kept = hiddenApart({ ...(relations ? { relations } : {}), ...linksBeside(article, stand, graph) }, (id) => keptFrom(article.visibility, visibilityOf(id)), words);
  if (article.visibility !== 'selected') return kept;
  const openArticle = (id: string | null | undefined): string | undefined => {
    const node = graph.byId.get(id ?? '');
    const articleId = node?.visibility === 'party' ? node.payload.wikiId : null;
    return articleId && visibilityOf(articleId) === 'party' ? articleId : undefined;
  };
  const { ties, parentId } = stand;
  const place = openArticle(ties.seat ?? ties.places[0] ?? parentId);
  const above = openArticle(ties.partOf);
  const member = ties.member.filter((entry) => !entry.secret).flatMap(({ id }) => openArticle(id) ?? []);
  const memberOf = [...new Set([...member, ...(kept.memberOf ?? [])])].slice(0, WIKI_LIMITS.memberOf);
  return { ...(place ? { locatedIn: place } : {}), ...(above ? { partOf: { id: above } } : {}), ...kept, ...(memberOf.length > 0 ? { memberOf } : {}) };
}
