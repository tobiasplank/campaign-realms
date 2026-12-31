/**
 * DM roles: carries out what articles.ts plans when the wiki or the register
 * opens, without a word: entries for articles that have none, and links an
 * entry takes over from its article. Every step can be repeated: an entry has
 * the same id in every DM's browser, so of two who make it at once one is
 * refused, and after an interruption the next page goes on where it stopped.
 */
import { campaignChanged } from '../api/shared';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { CampaignContentVisibility } from '../../types/database.types';
import type { Identity } from '../crypto/identity';
import { keyedRowId } from '../crypto/rowId';
import type { WikiLinks, WikiPayload } from '../wiki/entry';
import { WIKI_CONTENT } from '../wiki/kinds';
import { loadWiki, type OpenWikiItem } from '../wiki/store';
import { isWorldType, linksBeside, planTogether, type Together } from './articles';
import type { WikiArticle, WorldHint } from './hints';
import { buildWorldGraph, openWorldNodes, type WorldGraph, type WorldNode } from './index';
import { WORLD_CONTENT } from './kinds';
import { isWorldNotes, type VisibilityOf } from './links';
import { mergeNotes, NO_NOTES, notesIn, notesPayload, notesRowId, pruneNotes, sameNotes, type WorldNotes } from './notes';
import { writeKeyedRow } from './rows';
import { saveWorldNode } from './saving';

const TRIES = 3;

const hasStatus = (err: unknown, status: number): boolean => err instanceof ContentRequestError && err.status === status;
const reasonOf = (err: unknown): string | number => (err instanceof ContentRequestError ? err.status : err instanceof Error ? err.name : 'unknown');

/** Id of the entry an article gets. Where the entry it had before stays without it, the next one gets another id. */
export async function entryIdOf(campaignId: string, articleId: string, dmKey: Uint8Array, known: ReadonlyMap<string, WorldNode> = new Map()): Promise<string> {
  const id = await keyedRowId('world-of-wiki', campaignId, articleId, dmKey);
  return known.has(id) ? keyedRowId('world-of-wiki-again', campaignId, articleId, dmKey) : id;
}

// ---------------------------------------------------------------------------
// What DM roles decided
// ---------------------------------------------------------------------------

interface NotesRow {
  notes: WorldNotes;
  handle: ContentHandle;
  rekey: boolean;
}

/** Rows of notes, the one that is written to first; `whole`: none was closed to these keys */
async function openNotes(campaignId: string, keys: CampaignKeys, identity: Identity): Promise<{ rows: NotesRow[]; whole: boolean }> {
  const rows: NotesRow[] = [];
  let whole = true;
  for (const record of await fetchCampaignContent(campaignId, ['world_secret'])) {
    const opened = await openCampaignContent(WORLD_CONTENT, record, keys, identity).catch(() => null);
    if (!opened || (!opened.ok && opened.reason === 'no-key')) whole = false;
    if (opened?.ok && opened.value.kind === 'world_secret' && isWorldNotes(opened.value.payload)) rows.push({ notes: notesIn(opened.value.payload), handle: opened.handle, rekey: record.rekeyRequired });
  }
  return { rows: rows.sort((a, b) => (a.handle.id < b.handle.id ? -1 : 1)), whole };
}

const notesOf = (rows: readonly NotesRow[]): WorldNotes => mergeNotes(rows.map((row) => row.notes));

/** Changes what is noted; somebody else's change in the meantime is kept */
export async function changeNotes(campaignId: string, change: (notes: WorldNotes) => WorldNotes, keys: CampaignKeys, identity: Identity): Promise<void> {
  const dm = keys.keys.dm;
  if (!dm) throw new Error('keys-missing');
  const write = (notes: WorldNotes, row: NotesRow | null) =>
    writeKeyedRow(campaignId, { kind: 'world_secret', visibility: 'gm', payload: notesPayload(notes) }, row, () => notesRowId(campaignId, dm.key), keys, identity);
  for (let left = TRIES; ; left--) {
    const { rows, whole } = await openNotes(campaignId, keys, identity);
    if (!whole && rows.length === 0) throw new Error('keys-missing');
    const next = change(notesOf(rows));
    try {
      if (!sameNotes(next, rows[0]?.notes ?? NO_NOTES)) await write(next, rows[0] ?? null);
      for (const row of rows.slice(1)) await deleteCampaignContent(campaignId, row.handle.id).catch(() => undefined);
      return;
    } catch (err) {
      if (!hasStatus(err, 409) || left <= 1) throw err;
      campaignChanged(campaignId);
    }
  }
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

/** The article as it is stored, without what secret passages add */
export const articleOf = ({ id, visibility, stored }: OpenWikiItem): WikiArticle => ({ id, visibility, payload: stored });

/** What is missing as things are now */
export interface TogetherLook {
  graph: WorldGraph;
  hints: WorldHint[];
  /** Articles that have no entry because a DM deleted it */
  left: string[];
}

export interface TogetherState extends TogetherLook {
  /** Something was stored: lists loaded before are old */
  changed: boolean;
}

interface Loaded {
  items: OpenWikiItem[];
  graph: WorldGraph;
  notes: WorldNotes;
  /** An entry or note these keys don't open could be the one that is missing: then nothing is made */
  whole: boolean;
}

async function load(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<Loaded> {
  const [{ items }, world, notes] = await Promise.all([loadWiki(campaignId, keys, identity, ['wiki', 'wiki_fragment']), openWorldNodes(campaignId, keys, identity), openNotes(campaignId, keys, identity)]);
  return { items, graph: buildWorldGraph(world.nodes, lang), notes: notesOf(notes.rows), whole: world.complete && world.whole && notes.whole };
}

async function idsFor(campaignId: string, items: readonly OpenWikiItem[], graph: WorldGraph, dmKey: Uint8Array): Promise<Map<string, string>> {
  const missing = items.filter(({ id, stored }) => isWorldType(stored.type) && !graph.byWikiId.has(id));
  return new Map(await Promise.all(missing.map(async ({ id }) => [id, await entryIdOf(campaignId, id, dmKey, graph.byId)] as const)));
}

/** Links an article for all members still names although their target is not for all of them; its entry has them by now */
function tellsTooMuch(item: OpenWikiItem, visibilityOf: VisibilityOf): boolean {
  const { locatedIn, partOf, memberOf = [] } = item.stored.links;
  return item.visibility === 'party' && [locatedIn, partOf?.id, ...memberOf].some((id) => id && ['gm', 'selected'].includes(visibilityOf(id) ?? ''));
}

const withoutLinks = (payload: WikiPayload, beside: Partial<WikiLinks>): WikiPayload => ({ ...payload, links: { ...(payload.links.relations ? { relations: payload.links.relations } : {}), ...beside } });

/**
 * Brings articles and entries together and says what only a DM can decide.
 * DM roles without the DM key and players get null.
 */
export async function bringTogether(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<TogetherState | null> {
  const dm = keys.keys.dm;
  if (!dm) return null;
  let state = await load(campaignId, keys, identity, lang);
  const articles = state.items.map(articleOf);
  let plan = planTogether(articles, state.graph, state.notes, await idsFor(campaignId, state.items, state.graph, dm.key));
  const exposed = (known: VisibilityOf) => state.items.filter((item) => (state.notes.taken.includes(item.id) || plan.settled.includes(item.id)) && tellsTooMuch(item, known));
  const seen = new Map([...state.items, ...state.graph.nodes].map(({ id, visibility }) => [id, visibility]));
  if (!state.whole || (plan.create.length + plan.fill.length + plan.settled.length === 0 && exposed((id) => seen.get(id)).length === 0)) return { ...lookOf(state, plan), changed: false };

  // What was loaded may be a minute old; before anything is written, the server is asked
  const outline = await requestContentOutline(campaignId);
  const known = new Map<string, CampaignContentVisibility>(outline.map((row) => [row.id, row.visibility]));
  if (outline.some((row) => (row.kind === 'world' || row.kind === 'wiki') && !seen.has(row.id))) {
    campaignChanged(campaignId);
    state = await load(campaignId, keys, identity, lang);
    plan = planTogether(state.items.map(articleOf), state.graph, state.notes, await idsFor(campaignId, state.items, state.graph, dm.key));
    if (!state.whole) return { ...lookOf(state, plan), changed: false };
  }
  const settled = await carryOut(campaignId, plan, known, keys, identity);
  const toNote = plan.settled.filter((id) => settled(id));
  if (toNote.length > 0) {
    const exists = (id: string) => known.has(id);
    await changeNotes(campaignId, (notes) => pruneNotes({ ...notes, taken: [...notes.taken, ...toNote] }, exists, exists), keys, identity);
  }
  await clearArticles(campaignId, state.items.filter((item) => (state.notes.taken.includes(item.id) || toNote.includes(item.id)) && tellsTooMuch(item, (id) => known.get(id))), plan, state.graph, keys, identity);

  campaignChanged(campaignId);
  const after = await load(campaignId, keys, identity, lang);
  return { ...lookOf(after, planTogether(after.items.map(articleOf), after.graph, after.notes, await idsFor(campaignId, after.items, after.graph, dm.key))), changed: true };
}

const lookOf = ({ graph, notes }: Loaded, { hints }: Together): TogetherLook => ({ graph, hints, left: notes.left });

/** DM roles: what is missing, without changing anything */
export async function lookTogether(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<TogetherLook | null> {
  const dm = keys.keys.dm;
  if (!dm) return null;
  const state = await load(campaignId, keys, identity, lang);
  return lookOf(state, planTogether(state.items.map(articleOf), state.graph, state.notes, await idsFor(campaignId, state.items, state.graph, dm.key)));
}

/** Makes the entries and hands the links over; tells of which articles everything went well */
async function carryOut(campaignId: string, plan: Together, known: Map<string, CampaignContentVisibility>, keys: CampaignKeys, identity: Identity): Promise<(articleId: string) => boolean> {
  const failed = new Set<string>();
  // Entries of this run that come later count as well: a link to one is no link to something unknown
  for (const { id, visibility } of plan.create) if (!known.has(id)) known.set(id, visibility);
  const visibilityOf: VisibilityOf = (id) => known.get(id);
  for (const { article, ...entry } of plan.create) {
    try {
      await saveWorldNode({ campaignId, ...entry, wikiId: article.id }, null, keys, identity, { visibilityOf });
    } catch (err) {
      failed.add(article.id);
      // Another DM makes the same entry at this moment
      if (!hasStatus(err, 409)) throw err;
    }
  }
  for (const { node, article, parentId, ties } of plan.fill) {
    try {
      await saveWorldNode({ ...inputOf(campaignId, node), ...(parentId ? { parentId } : {}), ...(ties ? { ties } : {}) }, node, keys, identity, { visibilityOf });
    } catch (err) {
      failed.add(article.id);
      if (!hasStatus(err, 409)) throw err;
    }
  }
  return (articleId) => !failed.has(articleId);
}

export const inputOf = (campaignId: string, { visibility, payload: { title, type, parentId, summary, wikiId } }: WorldNode) => ({ campaignId, title, type, parentId, summary, wikiId, visibility: visibility === 'party' ? ('party' as const) : ('gm' as const) });

/** Takes the links out of articles whose readers are not to know their targets */
async function clearArticles(campaignId: string, items: readonly OpenWikiItem[], plan: Together, graph: WorldGraph, keys: CampaignKeys, identity: Identity): Promise<void> {
  const made = new Set(plan.create.map(({ article }) => article.id));
  for (const item of items) {
    const payload = withoutLinks(item.stored, linksBeside({ payload: item.stored }, (id) => graph.byWikiId.has(id) || made.has(id)));
    try {
      await saveWithRetry(() => saveCampaignContent(WIKI_CONTENT, { campaignId, kind: 'wiki', visibility: item.record.visibility, payload, previous: item.handle }, keys, identity));
    } catch (err) {
      console.error('[world] Taking hidden links out of an article failed:', reasonOf(err));
    }
  }
}
