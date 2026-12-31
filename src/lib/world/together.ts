/**
 * DM roles: carries out what articles.ts plans when the wiki or the register
 * opens, without a word: entries for articles that have none, and links an
 * entry takes over from its article. Every step can be repeated: an entry has
 * the same id in every DM's browser, so of two who make it at once one is
 * refused, and after an interruption the next page goes on where it stopped.
 *
 * A first run can take minutes while other DMs go on. So nothing is written
 * from what was loaded without asking the server again in short intervals; as
 * soon as an article or entry is gone, new or has other readers, everything
 * is loaded and planned anew.
 */
import { campaignChanged } from '../api/shared';
import type { CampaignKeys } from '../campaign/keys';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, requestCampaignContent, requestContentOutline, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import type { CampaignContentVisibility } from '../../types/database.types';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { isKeyedRowId, keyedRowId } from '../crypto/rowId';
import type { WikiRelation } from '../wiki/entry';
import { WIKI_CONTENT } from '../wiki/kinds';
import { loadWiki, type OpenWikiItem } from '../wiki/store';
import { fragmentPayload, NO_ANCHOR } from '../wiki/secrets';
import { isWorldType, kindOf, linksBeside, planTogether, standOf, type Together } from './articles';
import type { WikiArticle, WorldHint } from './hints';
import { buildWorldGraph, openWorldNodes, type WorldGraph, type WorldNode } from './index';
import { WORLD_CONTENT } from './kinds';
import { isWorldNotes } from './links';
import { mergeNotes, NO_NOTES, notesIn, notesPayload, notesRowId, pruneNotes, sameNotes, type WorldNotes } from './notes';
import { writeKeyedRow } from './rows';
import { deleteWorldNode, saveWorldNode } from './saving';
import type { WorldTies } from './ties';
import { keptFrom, linksToStore, type LinkWords } from './stored';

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
async function openNotes(campaignId: string, keys: CampaignKeys, identity: Identity, request = requestCampaignContent): Promise<{ rows: NotesRow[]; whole: boolean }> {
  const rows: NotesRow[] = [];
  let whole = true;
  for (const record of await request(campaignId, ['world_secret'])) {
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
  fragmentIds: ReadonlySet<string>;
  graph: WorldGraph;
  notes: WorldNotes;
  /** An entry or note these keys don't open could be the one that is missing: then nothing is made */
  whole: boolean;
}

/** `forWriting`: notes come from the server, not from an answer that may be as old as the entries */
async function load(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string, forWriting = false): Promise<Loaded> {
  const [{ items, fragmentIds }, world] = await Promise.all([loadWiki(campaignId, keys, identity, ['wiki', 'wiki_fragment']), openWorldNodes(campaignId, keys, identity)]);
  // Who deletes an entry notes it first: read after the entries, the note of one that is missing is always there
  const notes = await openNotes(campaignId, keys, identity, forWriting ? requestCampaignContent : fetchCampaignContent);
  return { items, fragmentIds, graph: buildWorldGraph(world.nodes, lang), notes: notesOf(notes.rows), whole: world.complete && world.whole && notes.whole };
}

async function idsFor(campaignId: string, items: readonly OpenWikiItem[], graph: WorldGraph, dmKey: Uint8Array): Promise<Map<string, string>> {
  const missing = items.filter(({ id, stored }) => isWorldType(stored.type) && !graph.byWikiId.has(id));
  return new Map(await Promise.all(missing.map(async ({ id }) => [id, await entryIdOf(campaignId, id, dmKey, graph.byId)] as const)));
}

const planFor = async (campaignId: string, { items, graph, notes }: Loaded, dmKey: Uint8Array): Promise<Together> => planTogether(items.map(articleOf), graph, notes, await idsFor(campaignId, items, graph, dmKey));

/** How often everything is loaded anew before the next page goes on */
const ROUNDS = 8;
/** The server is asked again after so many writes, or so long after the last answer */
const ASK_AFTER = { writes: 5, ms: 3000 };

type Readers = Map<string, CampaignContentVisibility>;

/** Articles and entries in the campaign with who reads each */
const pairedRows = (all: Readers, kinds: ReadonlyMap<string, string>): Readers => new Map([...all].filter(([id]) => ['wiki', 'world'].includes(kinds.get(id) ?? '')));

interface Watch {
  readersOf: (id: string) => CampaignContentVisibility | undefined;
  /** Something of this run was stored, or deleted (null) */
  wrote: (id: string, visibility: CampaignContentVisibility | null) => void;
  /** Throws `MovedError` when articles and entries are no longer as they were loaded */
  ask: () => Promise<void>;
}

class MovedError extends Error {}

async function askServer(campaignId: string): Promise<{ all: Readers; paired: Readers }> {
  const outline = await requestContentOutline(campaignId);
  const all: Readers = new Map(outline.map((row) => [row.id, row.visibility]));
  return { all, paired: pairedRows(all, new Map(outline.map((row) => [row.id, row.kind]))) };
}

/** `before`: what the server said right before `loaded` was loaded; rows these keys don't open are in it as well */
function watching(campaignId: string, before: Readers, loaded: Loaded): Watch {
  const expected: Readers = new Map(before);
  for (const { id, visibility } of [...loaded.items, ...loaded.graph.nodes]) expected.set(id, visibility);
  let known: Readers = expected;
  let [writes, asked] = [ASK_AFTER.writes, 0];
  return {
    readersOf: (id) => known.get(id),
    wrote: (id, visibility) => {
      writes++;
      for (const rows of [expected, known]) {
        if (visibility) rows.set(id, visibility);
        else rows.delete(id);
      }
    },
    ask: async () => {
      if (writes < ASK_AFTER.writes && Date.now() - asked < ASK_AFTER.ms) return;
      const { all, paired } = await askServer(campaignId);
      if (paired.size !== expected.size || [...paired].some(([id, visibility]) => expected.get(id) !== visibility)) throw new MovedError();
      known = all;
      [writes, asked] = [0, Date.now()];
    },
  };
}

/** Articles whose links the entry has taken over and that still say too much, or something that would be wrong once the entry moves */
function toClear({ items, graph, notes }: Loaded, readersOf: Watch['readersOf']): OpenWikiItem[] {
  const taken = new Set(notes.taken);
  return items.filter((item) => {
    const node = graph.byWikiId.get(item.id);
    if (!node || !taken.has(item.id)) return false;
    const { locatedIn, partOf, memberOf = [] } = item.stored.links;
    if ([locatedIn, partOf?.id, ...memberOf].some((id) => id && keptFrom(item.visibility, readersOf(id)))) return true;
    // "Part of" of a place and "member of" of an organization count as a second one from now on, unless the entry says the same
    const kind = item.visibility === 'selected' ? undefined : kindOf(node.payload.type);
    const second = kind === 'place' && partOf ? [partOf.id] : kind === 'group' ? memberOf : [];
    const beside = linksBeside({ payload: item.stored }, standOf(node), graph);
    return second.some((id) => beside.partOf?.id !== id && !beside.memberOf?.includes(id));
  });
}

/**
 * Entries a run made for an article that got fewer readers, or went, while
 * the page closed: every later run finds them by their id. Whoever saved one
 * since (a new version) decided who reads it, so it stays as it is; and who
 * deletes only the article takes it from the entry first (`letGo`).
 */
const leftOpen = ({ graph }: Loaded, readersOf: Watch['readersOf']): WorldNode[] =>
  graph.nodes.filter(({ id, visibility, handle, payload: { wikiId } }) => visibility === 'party' && wikiId !== null && handle?.revision === 1 && isKeyedRowId(id) && readersOf(wikiId) !== 'party');

/** They are for DM roles from now on. One without an article is not deleted: a DM decides that. */
async function closeLeftOpen({ campaignId, watch, keys, identity }: Run, nodes: readonly WorldNode[]): Promise<void> {
  for (const node of nodes) {
    await watch.ask();
    try {
      await saveWorldNode({ ...inputOf(campaignId, node), visibility: 'gm' }, node, keys, identity);
      watch.wrote(node.id, 'gm');
    } catch (err) {
      // Changed or closed by another DM at this moment
      if (!hasStatus(err, 409)) throw err;
      throw new MovedError();
    }
  }
}

/**
 * Brings articles and entries together and says what only a DM can decide.
 * DM roles without the DM key and players get null. `words`: how the links
 * are called where one becomes a relation for DM roles (stored.ts).
 */
export async function bringTogether(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string, words: LinkWords): Promise<TogetherState | null> {
  const dm = keys.keys.dm;
  if (!dm) return null;
  let state = await load(campaignId, keys, identity, lang);
  let plan = await planFor(campaignId, state, dm.key);
  /** Entries this run made, each with its article */
  const made = new Map<string, string>();
  const failed = new Set<string>();
  const seen = new Map([...state.items, ...state.graph.nodes].map(({ id, visibility }) => [id, visibility]));
  const isDue = (readersOf: Watch['readersOf']) => plan.create.length + plan.fill.length + plan.settled.length > 0 || leftOpen(state, readersOf).length > 0 || toClear(state, readersOf).some(({ id }) => !failed.has(id));
  if (!state.whole || !isDue((id) => seen.get(id))) return { ...lookOf(state, plan), changed: false };

  let changed = false;
  for (let round = 0; round < 2 * ROUNDS; round++) {
    // What the page has loaded may be a minute old
    campaignChanged(campaignId);
    const { all, paired } = await askServer(campaignId);
    state = await load(campaignId, keys, identity, lang, true);
    plan = await planFor(campaignId, state, dm.key);
    if (!state.whole) return { ...lookOf(state, plan), changed };
    const watch = watching(campaignId, paired, state);
    const run: Run = { campaignId, state, watch, keys, identity };
    try {
      if (await putRight(run, made, paired)) {
        changed = true;
        continue;
      }
      if (round >= ROUNDS || !isDue((id) => all.get(id))) return { ...lookOf(state, plan), changed };
      changed = true;
      const open = leftOpen(state, (id) => all.get(id));
      if (open.length > 0) {
        await closeLeftOpen(run, open);
        continue;
      }
      const lost = await carryOut(run, plan, made);
      const toNote = plan.settled.filter((id) => !lost.has(id));
      if (toNote.length > 0) {
        await watch.ask();
        const exists = (id: string) => watch.readersOf(id) !== undefined;
        await changeNotes(campaignId, (notes) => pruneNotes({ ...notes, taken: [...notes.taken, ...toNote] }, exists, exists), keys, identity);
      } else if (plan.create.length + plan.fill.length === 0) await clearArticles(run, toClear(state, (id) => all.get(id)).filter(({ id }) => !failed.has(id)), failed, words);
    } catch (err) {
      if (!(err instanceof MovedError)) throw err;
    }
  }
  campaignChanged(campaignId);
  state = await load(campaignId, keys, identity, lang);
  return { ...lookOf(state, await planFor(campaignId, state, dm.key)), changed };
}

const lookOf = ({ graph, notes }: Loaded, { hints }: Together): TogetherLook => ({ graph, hints, left: notes.left });

/** DM roles: what is missing, without changing anything */
export async function lookTogether(campaignId: string, keys: CampaignKeys, identity: Identity, lang: string): Promise<TogetherLook | null> {
  const dm = keys.keys.dm;
  if (!dm) return null;
  const state = await load(campaignId, keys, identity, lang);
  return lookOf(state, await planFor(campaignId, state, dm.key));
}

interface Run {
  campaignId: string;
  state: Loaded;
  watch: Watch;
  keys: CampaignKeys;
  identity: Identity;
}

/** Makes the entries and hands the links over; tells of which articles another DM was faster */
async function carryOut({ campaignId, watch, keys, identity }: Run, plan: Together, made: Map<string, string>): Promise<Set<string>> {
  const lost = new Set<string>();
  // Entries of this run that come later count as well: a link to one is no link to something unknown
  const planned = new Map(plan.create.map(({ id, visibility }) => [id, visibility]));
  const visibilityOf = (id: string) => watch.readersOf(id) ?? planned.get(id);
  const write = async (articleId: string, work: () => Promise<unknown>): Promise<boolean> => {
    await watch.ask();
    try {
      await work();
      return true;
    } catch (err) {
      if (!hasStatus(err, 409)) throw err;
      lost.add(articleId);
      return false;
    }
  };
  for (const { article, ...entry } of plan.create)
    if (await write(article.id, () => saveWorldNode({ campaignId, ...entry, wikiId: article.id }, null, keys, identity, { visibilityOf }))) {
      made.set(entry.id, article.id);
      watch.wrote(entry.id, entry.visibility);
    }
  for (const { node, article, parentId, ties } of plan.fill)
    if (await write(article.id, () => saveWorldNode({ ...inputOf(campaignId, node), ...(parentId ? { parentId } : {}), ...(ties ? { ties } : {}) }, node, keys, identity, { visibilityOf }))) watch.wrote(node.id, node.visibility);
  return lost;
}

export const inputOf = (campaignId: string, { visibility, payload: { title, type, parentId, summary, wikiId } }: WorldNode) => ({ campaignId, title, type, parentId, summary, wikiId, visibility: visibility === 'party' ? ('party' as const) : ('gm' as const) });

/**
 * Between the last answer of the server and a write lies a moment. What this
 * run made for an article that went or got fewer readers in it follows here,
 * and of two entries that DMs with different versions of the DM key made for
 * one article at once (the id depends on it) the same one goes everywhere.
 */
async function putRight({ campaignId, state: { graph }, watch, keys, identity }: Run, made: ReadonlyMap<string, string>, stored: Readers): Promise<boolean> {
  let changed = false;
  for (const [id, articleId] of made) {
    const node = graph.byId.get(id);
    if (!node || node.payload.wikiId !== articleId) continue;
    await watch.ask();
    const readers = stored.get(articleId);
    const [first, ...twins] = graph.nodes.filter(({ payload }) => payload.wikiId === articleId).sort((a, b) => (a.id < b.id ? -1 : 1));
    if (readers !== undefined && twins.length === 0 && (readers === 'party' || node.visibility !== 'party')) continue;
    changed = true;
    if (readers === undefined) {
      await deleteWorldNode(campaignId, node).catch(unlessGone);
      watch.wrote(id, null);
    } else if (twins.length > 0) {
      for (const twin of twins) {
        for (const other of graph.nodes) {
          const next = instead(other, twin.id, first.id);
          if (next && !twins.includes(other)) await saveWorldNode({ ...inputOf(campaignId, other), ...next }, other, keys, identity);
        }
        await deleteWorldNode(campaignId, twin).catch(unlessGone);
      }
      // Several entries changed: the rest is looked at as things are then
      return true;
    } else await saveWorldNode({ ...inputOf(campaignId, node), visibility: 'gm' }, node, keys, identity).then(() => watch.wrote(id, 'gm'));
  }
  return changed;
}

const unlessGone = (err: unknown): void => {
  if (!hasStatus(err, 404)) throw err;
};

/** Where an entry names `gone`, it names `kept`; null when it doesn't */
function instead({ payload: { parentId }, ties }: WorldNode, gone: string, kept: string): { parentId: string | null; ties?: WorldTies } | null {
  const swap = (id: string) => (id === gone ? kept : id);
  if (!ties) return parentId === gone ? { parentId: kept } : null;
  if (![...ties.places, ties.seat, ties.partOf, ...ties.member.map(({ id }) => id)].includes(gone)) return null;
  const member = ties.member.map((entry) => ({ ...entry, id: swap(entry.id) }));
  return {
    parentId,
    ties: { ...ties, places: [...new Set(ties.places.map(swap))], seat: ties.seat && swap(ties.seat), partOf: ties.partOf && swap(ties.partOf), member: member.filter(({ id }, index) => member.findIndex((entry) => entry.id === id) === index) },
  };
}

/**
 * Leaves in articles only what their entries can't say. What of it not all
 * readers may know goes into the passage for DM roles first: after an
 * interruption it stands twice, never nowhere.
 */
async function clearArticles({ campaignId, state: { graph, fragmentIds }, watch, keys, identity }: Run, items: readonly OpenWikiItem[], failed: Set<string>, words: LinkWords): Promise<void> {
  for (const item of items) {
    // Once each in a run: what has no room among the relations stays as it is
    failed.add(item.id);
    const node = graph.byWikiId.get(item.id);
    if (!node) continue;
    await watch.ask();
    const { relations = [], ...links } = linksToStore(articleOf(item), standOf(node), graph, watch.readersOf, words);
    const [open, hidden] = [relations.filter(({ audience }) => !audience), relations.filter(({ audience }) => audience)];
    try {
      if (hidden.length > 0) await keepHidden(campaignId, item, hidden, fragmentIds, keys, identity);
      const payload = { ...item.stored, links: { ...(open.length > 0 ? { relations: open } : {}), ...links } };
      await saveWithRetry(() => saveCampaignContent(WIKI_CONTENT, { campaignId, kind: 'wiki', visibility: item.record.visibility, payload, previous: item.handle }, keys, identity));
      watch.wrote(item.id, item.visibility);
    } catch (err) {
      console.error('[world] Leaving in an article what its entry lacks failed:', reasonOf(err));
    }
  }
}

/** Puts relations into the passage of an article that only DM roles read (wiki/secrets.ts) */
async function keepHidden(campaignId: string, item: OpenWikiItem, hidden: readonly WikiRelation[], fragmentIds: ReadonlySet<string>, keys: CampaignKeys, identity: Identity): Promise<void> {
  const known = item.fragments.find(({ payload }) => payload.part === 'links' && payload.audience === 'gm');
  const own = known?.payload.relations ?? [];
  const added = hidden.map(({ audience: _audience, ...relation }) => relation).filter(({ id, label }) => !own.some((relation) => relation.id === id && relation.label === label));
  if (added.length === 0) return;
  const payload = fragmentPayload(item.id, { id: '', audience: 'gm', veil: 'hidden', part: 'links', seq: 0, anchor: NO_ANCHOR, content: [], relations: [...own, ...added] });
  // The same id for every DM, so two at once don't both make one; taken by one these keys don't open: another
  const id = await keyedRowId('wiki-kept-links', campaignId, item.id, dmKeyOf(keys));
  await saveWithRetry(() => saveCampaignContent(WIKI_CONTENT, { campaignId, kind: 'wiki_fragment', visibility: 'gm', payload, ...(known ? { previous: known.handle } : { id: fragmentIds.has(id) ? uuidV7() : id }) }, keys, identity));
}

function dmKeyOf({ keys: { dm } }: CampaignKeys): Uint8Array {
  if (!dm) throw new Error('keys-missing');
  return dm.key;
}
