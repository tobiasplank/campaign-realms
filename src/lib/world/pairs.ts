/**
 * What a DM does with an article and its entry (places and organizations,
 * stage 3): saving both from the form of the article, answering the hints of
 * articles.ts, and deleting one or both. The article stays what its readers
 * know; the entry says where it belongs.
 */
import { campaignChanged } from '../api/shared';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, requestContentOutline } from '../campaignContent/client';
import type { Identity } from '../crypto/identity';
import { deleteWikiEntry, fetchWikiRecipients, loadWiki, saveWikiEntry } from '../wiki/store';
import { isWorldType } from './articles';
import { ChangedMeanwhileError, formBase, standsTheSame } from './formBase';
import type { Clash, WikiArticle, WorldHint } from './hints';
import { openWorldNodes, type WorldGraph, type WorldNode, type WorldNodeInput } from './index';
import { WORLD_LIMITS } from './node';
import { hintKey, type HintKind, type WorldNotes } from './notes';
import { ownWrite } from './ownWrites';
import { deleteWorldNode, saveWorldNode } from './saving';
import { NO_TIES, type WorldTies } from './ties';
import { changeNotes, entryIdOf, inputOf } from './together';

const without = (list: readonly string[], ...gone: string[]) => list.filter((entry) => !gone.includes(entry));

// ---------------------------------------------------------------------------
// Saving from the article's form
// ---------------------------------------------------------------------------

/** What an article and its entry can say alike; `readers` of an article for some players: DM roles only, like its entry */
export interface SharedWords {
  title: string;
  type: string;
  summary: string;
  readers: 'party' | 'gm';
}

export const wordsOfArticle = ({ visibility, payload }: WikiArticle): SharedWords => ({ title: payload.title, type: payload.type, summary: payload.summary ?? '', readers: visibility === 'party' ? 'party' : 'gm' });

/**
 * The words of an entry after its article changed: what both said alike stays
 * alike, what the entry says in its own way stays its own. An entry never
 * opens to members because of an article that was not alike, and one that
 * more members read than the article keeps its words (`keepsWords`).
 */
export function wordsAfter(node: WorldNode, before: SharedWords | null, now: SharedWords): Omit<SharedWords, 'readers'> & { visibility: 'party' | 'gm' } {
  const { payload } = node;
  const readers = node.visibility === 'party' ? 'party' : 'gm';
  const visibility = before && readers === before.readers ? now.readers : readers;
  const alike = <T>(entry: T, was: T | undefined, next: T): T => (before && entry === was && (visibility === 'gm' || now.readers === 'party') ? next : entry);
  return {
    title: alike(payload.title as string, before?.title.slice(0, WORLD_LIMITS.title), now.title.slice(0, WORLD_LIMITS.title)),
    type: alike(payload.type as string, before?.type, now.type),
    summary: alike(payload.summary, before?.summary.slice(0, WORLD_LIMITS.summary), now.summary.slice(0, WORLD_LIMITS.summary)),
    visibility,
  };
}

/** Whether an entry did not follow its article because more members read the entry */
export function keepsWords(node: WorldNode, before: SharedWords | null, now: SharedWords): boolean {
  const kept = wordsAfter(node, before, now);
  if (kept.visibility === 'gm' || now.readers === 'party') return false;
  const said = wordsAfter({ ...node, visibility: 'gm' }, before && { ...before, readers: 'gm' }, now);
  return said.title !== kept.title || said.type !== kept.type || said.summary !== kept.summary;
}

export interface ArticleEntryInput {
  campaignId: string;
  /** As it is stored now */
  article: WikiArticle;
  /** As it was when the form opened; null for a new article */
  before: WikiArticle | null;
  /** The entry it has or is to get; null: a new one */
  node: WorldNode | null;
  /** The register the form shows */
  graph: Pick<WorldGraph, 'byId'>;
  parentId: string | null;
  ties: WorldTies;
  /** The entry as it was when `parentId` and `ties` were entered. When it stands elsewhere by now, nothing is stored over that. */
  opened: WorldNode | null;
}

/** Stores the entry of an article that was just saved */
export const saveArticleEntry = (input: ArticleEntryInput, keys: CampaignKeys, identity: Identity): Promise<string | null> => ownWrite(() => storeArticleEntry(input, keys, identity));

async function storeArticleEntry({ campaignId, article, before, node, graph, parentId, ties, opened }: ArticleEntryInput, keys: CampaignKeys, identity: Identity): Promise<string | null> {
  const dm = keys.keys.dm;
  if (!dm) throw new Error('keys-missing');
  const now = wordsOfArticle(article);
  if (!isWorldType(now.type)) return null;
  const store = async (previous: WorldNode | null, id?: string) => {
    if (opened && previous && !standsTheSame(opened, previous)) throw new ChangedMeanwhileError();
    const { title, type, summary, visibility } = previous ? wordsAfter(previous, before && wordsOfArticle(before), now) : { ...now, title: now.title.slice(0, WORLD_LIMITS.title), summary: now.summary.slice(0, WORLD_LIMITS.summary), visibility: now.readers };
    if (!isWorldType(type)) throw new Error('invalid');
    return saveWorldNode({ campaignId, title, type, summary, visibility, parentId, ties, wikiId: article.id, ...(id ? { id } : {}) }, previous, keys, identity, { readers: 'silent' });
  };
  const id = node?.id ?? (await entryIdOf(campaignId, article.id, dm.key, graph.byId));
  try {
    return await store(node, id);
  } catch (err) {
    // Another page was faster: it changed the entry, or saw the new article and made one with less in it
    if (!(err instanceof ContentRequestError) || err.status !== 409) throw err;
    campaignChanged(campaignId);
    const stored = (await openWorldNodes(campaignId, keys, identity)).nodes.find((entry) => entry.id === id);
    if (!stored || (stored.payload.wikiId ?? article.id) !== article.id) throw err;
    return store(stored);
  }
}

// ---------------------------------------------------------------------------
// Answers to hints
// ---------------------------------------------------------------------------

/** The entry a hint is about as it is stored now; refused when it says something else than the hint was read with */
const asRead = async (campaignId: string, node: WorldNode, keys: CampaignKeys, identity: Identity): Promise<WorldNode> => formBase(node, (await openWorldNodes(campaignId, keys, identity)).nodes.find(({ id }) => id === node.id));

/** Saves the entry of a hint with something changed */
const changeEntry = (campaignId: string, node: WorldNode, change: (now: WorldNode) => Partial<WorldNodeInput>, keys: CampaignKeys, identity: Identity): Promise<string> =>
  ownWrite(async () => {
    const now = await asRead(campaignId, node, keys, identity);
    return saveWorldNode({ ...inputOf(campaignId, now), ...change(now) }, now, keys, identity, { readers: 'silent' });
  });

/** Both are the same: the entry gets the article */
export const linkBoth = (campaignId: string, { node, article }: Extract<WorldHint, { kind: 'name' }>, keys: CampaignKeys, identity: Identity): Promise<string> =>
  changeEntry(campaignId, node, () => ({ wikiId: article.id }), keys, identity);

/** Two different things of the same name: the article gets an entry of its own with the next run */
export const keepApart = (campaignId: string, { node, article }: Extract<WorldHint, { kind: 'name' }>, keys: CampaignKeys, identity: Identity): Promise<void> =>
  changeNotes(campaignId, (notes) => ({ ...notes, apart: [...notes.apart, `${article.id}:${node.id}`], quiet: without(notes.quiet, hintKey('name', article.id)) }), keys, identity);

export const putAway = (campaignId: string, kind: HintKind, id: string, keys: CampaignKeys, identity: Identity): Promise<void> => changeNotes(campaignId, (notes) => ({ ...notes, quiet: [...notes.quiet, hintKey(kind, id)] }), keys, identity);

/** The article gets an entry again */
export const enterAgain = (campaignId: string, articleId: string, keys: CampaignKeys, identity: Identity): Promise<void> =>
  changeNotes(campaignId, (notes) => ({ ...notes, left: without(notes.left, articleId), quiet: without(notes.quiet, hintKey('left', articleId)) }), keys, identity);

/** Both kinds of question are answered with it: the entry counts as it is now */
const noteTaken = (articleId: string) => (notes: WorldNotes): WorldNotes => ({ ...notes, taken: [...notes.taken, articleId], quiet: [...notes.quiet, hintKey('choice', articleId)] });

/** The entry with what its article says instead. A membership only the article's readers know of stays a secret. */
export function takenOver(node: WorldNode, clashes: readonly Clash[]): { parentId: string | null; ties: WorldTies } {
  let { parentId } = node.payload;
  const ties = { ...(node.ties ?? NO_TIES) };
  for (const { what, said, counts, ranks } of clashes) {
    if (what === 'above') ties.partOf = said;
    else if (what === 'rank' && ranks) ties.member = ties.member.map((entry) => (entry.id === said ? { ...entry, rank: ranks[0] } : entry));
    else if (what === 'member') ties.member = [...ties.member.filter(({ id }) => id !== said), { id: said, secret: true }];
    else if (what === 'place' && !node.ties) parentId = said;
    else if (what === 'place') {
      ties.places = [...new Set(ties.places.length > 0 ? ties.places.map((id) => (id === counts ? said : id)) : [said])];
      if (ties.seat === counts) ties.seat = said;
    }
  }
  return { parentId, ties };
}

/** Settles where article and entry disagree: `article` puts its words into the entry, `entry` leaves everything as it counts already */
export async function settleClash(campaignId: string, { node, article, clashes }: Extract<WorldHint, { kind: 'clash' }>, by: 'article' | 'entry', keys: CampaignKeys, identity: Identity): Promise<void> {
  if (by === 'article')
    await changeEntry(
      campaignId,
      node,
      (now) => {
        const { parentId, ties } = takenOver(now, clashes);
        return { parentId, ...(now.ties ? { ties } : {}) };
      },
      keys,
      identity,
    );
  await changeNotes(campaignId, noteTaken(article.id), keys, identity);
}

/** The entry with the one a DM chose of several its article names; the others stay in the article (`linksBeside`) */
export function chosen(node: WorldNode, { slot, article }: Pick<Extract<WorldHint, { kind: 'choice' }>, 'slot' | 'article'>, target: string): Partial<Pick<WorldNodeInput, 'parentId' | 'ties'>> {
  if (slot === 'place') return { parentId: target };
  const { ties = NO_TIES } = node;
  if (slot === 'above') return { ties: { ...ties, partOf: target } };
  return { ties: { ...ties, member: ties.member.map((entry) => (entry.id === target && article.payload.rank ? { ...entry, rank: article.payload.rank } : entry)) } };
}

export async function settleChoice(campaignId: string, hint: Extract<WorldHint, { kind: 'choice' }>, target: string, keys: CampaignKeys, identity: Identity): Promise<void> {
  await changeEntry(campaignId, hint.node, (now) => chosen(now, hint, target), keys, identity);
  await putAway(campaignId, 'choice', hint.id, keys, identity);
}

/** Puts an entry without a place at one, or a person without an organization into one */
export const connect = (campaignId: string, { kind, node }: Extract<WorldHint, { kind: 'place' | 'group' }>, target: string, keys: CampaignKeys, identity: Identity): Promise<string> => {
  const { ties = NO_TIES } = node;
  const next: WorldTies = kind === 'group' ? { ...ties, member: [...ties.member, { id: target }] } : { ...ties, places: [target], seat: node.payload.type === 'person' || node.payload.type === 'creature' ? null : target };
  return changeEntry(campaignId, node, () => ({ ties: next }), keys, identity);
};

// ---------------------------------------------------------------------------
// Deleting
// ---------------------------------------------------------------------------

/** Before an entry goes and its article stays: noted first, or the next page would make it again */
export const deleteEntryAlone = async (campaignId: string, node: WorldNode, keys: CampaignKeys, identity: Identity): Promise<void> => {
  const { wikiId } = node.payload;
  const isStored = wikiId !== null && (await requestContentOutline(campaignId)).some((row) => row.id === wikiId);
  if (isStored) await leaveArticle(campaignId, wikiId, keys, identity);
  await deleteWorldNode(campaignId, node);
};

/** The entry names its article no longer */
const forgetArticle = (campaignId: string, node: WorldNode, keys: CampaignKeys, identity: Identity): Promise<string> => changeEntry(campaignId, node, () => ({ wikiId: null }), keys, identity);

/**
 * Before only the article of an entry is deleted: noted first, so no page
 * makes another entry in between, then the entry names it no longer. An entry
 * that still names a missing article was never decided on (`followsArticle`).
 */
export async function letGo(campaignId: string, node: WorldNode, keys: CampaignKeys, identity: Identity): Promise<void> {
  if (node.payload.wikiId) await leaveArticle(campaignId, node.payload.wikiId, keys, identity);
  await forgetArticle(campaignId, node, keys, identity);
}

/** The article of an entry goes on without it: noted, so no page makes another one */
export const leaveArticle = (campaignId: string, articleId: string, keys: CampaignKeys, identity: Identity): Promise<void> => changeNotes(campaignId, (notes) => ({ ...notes, left: [...notes.left, articleId] }), keys, identity);

/** `apart`: more members read the article than the entry, so it keeps its words */
export type Followed = 'none' | 'followed' | 'apart';

/**
 * After an entry was saved: name and type of its article follow where both
 * had the same, unless members read the article who don't know the entry.
 * The article keeps its readers and its summary.
 */
export async function followEntry(campaignId: string, before: WorldNode, { title, type, visibility: readers }: Pick<WorldNodeInput, 'title' | 'type' | 'visibility'>, keys: CampaignKeys, identity: Identity): Promise<Followed> {
  const { payload } = before;
  if (!payload.wikiId || (payload.title === title && payload.type === type)) return 'none';
  const { items, fragmentIds } = await loadWiki(campaignId, keys, identity);
  const item = items.find(({ id }) => id === payload.wikiId);
  if (!item || !isWorldType(type)) return 'none';
  const next = { ...item.payload, ...(item.payload.title.slice(0, WORLD_LIMITS.title) === payload.title ? { title } : {}), ...(item.payload.type === payload.type ? { type } : {}) };
  if (next.title === item.payload.title && next.type === item.payload.type) return 'none';
  if (readers === 'gm' && (item.visibility !== 'gm' || item.payload.audience)) return 'apart';
  const visibility = item.payload.audience ? 'selected' : item.visibility === 'gm' ? 'gm' : 'party';
  await saveWikiEntry({ campaignId, payload: next, visibility, previous: item, id: item.id, reserved: fragmentIds }, await fetchWikiRecipients(campaignId, identity), keys, identity);
  return 'followed';
}

/** Entry and article go together, the article first: after an interruption the entry still stands there with the way to delete it */
export async function deleteWithArticle(campaignId: string, node: WorldNode, keys: CampaignKeys, identity: Identity): Promise<void> {
  const { items, comments } = await loadWiki(campaignId, keys, identity);
  const article = items.find(({ id }) => id === node.payload.wikiId);
  if (article) await deleteWikiEntry(campaignId, article, comments);
  await deleteWorldNode(campaignId, node);
}
