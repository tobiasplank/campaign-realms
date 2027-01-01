/**
 * Writing entries, their hidden links, the links of persons and whereabouts
 * (index.ts says what stands where). Apart from reading, so pages that only
 * show or pick places don't load it: they save through index.ts.
 */
import type { CampaignKeys } from '../campaign/keys';
import { keepAiMark } from '../campaignContent/aiMark';
import { ContentRequestError, deleteCampaignContent, saveCampaignContent, type ContentHandle } from '../campaignContent/client';
import { saveWithRetry } from '../campaignContent/library';
import { uuidV7 } from '../crypto/campaignContent';
import type { Identity } from '../crypto/identity';
import { isKeyedRowId } from '../crypto/rowId';
import { changeCampaignRow } from './campaignRow';
import { mergeWhereabouts, NO_PLACES, samePlaces, sameWhereabouts, splitWhereabouts, whereaboutsRowId, type HiddenPlaces, type SplitWhereabouts } from './hiddenWhereabouts';
import { contentVisibility, HiddenLinksError, linksOf, WorldNodeError, type LinksRow, type OpenWhereabouts, type OpenWorldLinks, type OpenWorldSecret, type SaveWorldOptions, type WorldNode, type WorldNodeInput } from './index';
import { WORLD_CONTENT } from './kinds';
import { fitsWithoutRow, LINK_FIELDS, linksRowId, NO_LINKS, sameLinks, splitLinks, stillNamed, type NodeLinks, type SplitLinks, type VisibilityOf, type WorldLinksPayload } from './links';
import { WORLD_LIMITS, type WorldNodePayload } from './node';
import { OPENED_ROW } from './opened';
import { refused, writeKeyedRow } from './rows';
import type { WorldSecretPayload } from './secret';
import { tiesInRows } from './tieRows';
import { storeTies } from './tieSaving';
import { cleanTies, hasTies, hiddenRanks, mergeTies, mirrorOf, NO_TIES, sameTies, splitTies, tiesBefore } from './ties';
import { EMPTY_WHEREABOUTS, type WhereaboutsPayload } from './whereabouts';

export { saveCharacterTies } from './tieSaving';

/** Links stand in more rows than the one that is written to */
export const isScattered = (links: OpenWorldLinks | null | undefined): boolean => links?.others.some((row) => !sameLinks(row, NO_LINKS)) ?? false;

/**
 * Writes a row of hidden links. Its id is the same for every DM role
 * (`linksRowId`), so of two who create it at once one is refused, and it is
 * never deleted while the entry exists, only emptied, so every change of it is
 * checked against the version it was made from.
 */
async function writeRow(campaignId: string, worldId: string, links: NodeLinks, row: LinksRow | null, keys: CampaignKeys, identity: Identity): Promise<LinksRow> {
  const dm = keys.keys.dm;
  if (!dm) throw new WorldNodeError('keys-missing');
  const payload: WorldLinksPayload = { v: 1, worldId: worldId.toLowerCase(), ...(links.parentId ? { parentId: links.parentId } : {}), ...(links.wikiId ? { wikiId: links.wikiId } : {}) };
  const handle = await writeKeyedRow(campaignId, { kind: 'world_secret', visibility: 'gm', payload }, row, () => linksRowId(campaignId, worldId, dm.key), keys, identity);
  return { ...linksOf(links), handle, rekey: false };
}

/** Writes the hidden links into the one row that counts */
const writeLinks = async (campaignId: string, worldId: string, links: NodeLinks, before: OpenWorldLinks | null, keys: CampaignKeys, identity: Identity): Promise<OpenWorldLinks> => ({
  ...(await writeRow(campaignId, worldId, links, before, keys, identity)),
  others: before?.others ?? [],
});

/** Empties the other rows of an entry once the one that counts holds their links */
async function emptyOthers(campaignId: string, worldId: string, links: OpenWorldLinks, keys: CampaignKeys, identity: Identity): Promise<void> {
  for (const row of links.others) if (!sameLinks(row, NO_LINKS)) await writeRow(campaignId, worldId, NO_LINKS, row, keys, identity);
}

/**
 * An entry a run made for its article (together.ts) that members still read
 * while they don't read the article any more, or not all of them: the article
 * changed on its own, or at the very moment the entry was made. No DM decided
 * that, so it becomes one for DM roles, whichever page finds it. An entry a DM
 * opened is noted (opened.ts) and stays. Who opened one before there were
 * notes put the link to an article for DM roles into their row, so only a
 * link that stands in the entry itself counts. Who deletes only the article
 * takes it from the entry first (`letGo`).
 */
export function followsArticle({ id, visibility, stored, opened }: WorldNode, visibilityOf: VisibilityOf): boolean {
  return visibility === 'party' && !opened && isKeyedRowId(id) && Boolean(stored?.wikiId) && visibilityOf(stored?.wikiId ?? '') !== 'party';
}

/** Notes that a DM opened an entry on its own, or that it follows its article again. Entries that are gone are forgotten. */
async function noteOpened(campaignId: string, id: string, isOpened: boolean, keys: CampaignKeys, identity: Identity): Promise<boolean> {
  const known = await contentVisibility(campaignId);
  return changeCampaignRow(OPENED_ROW, campaignId, (opened) => [...opened.filter((other) => other !== id && known.has(other)), ...(isOpened ? [id] : [])], keys, identity);
}

/** Such an entry with its ties, for DM roles from now on */
export const closeWithArticle = (campaignId: string, node: WorldNode, keys: CampaignKeys, identity: Identity): Promise<string> => {
  const { title, type, parentId, summary, wikiId } = node.payload;
  return saveWorldNode({ campaignId, title, type, parentId, summary, wikiId, visibility: 'gm' }, node, keys, identity);
};

/** The entry alone, as it is to be stored */
const storeEntry = (campaignId: string, id: string, visibility: 'party' | 'gm', payload: WorldNodePayload, previous: WorldNode | null, keys: CampaignKeys, identity: Identity): Promise<ContentHandle> =>
  saveWithRetry(() =>
    saveCampaignContent(WORLD_CONTENT, { campaignId, kind: 'world', visibility, payload, ...(previous?.handle ? { previous: previous.handle, rekey: previous.record?.rekeyRequired === true } : { id }) }, keys, identity),
  );

/**
 * Stores an entry and its hidden links in an order in which no interruption
 * loses a link: a link is written to its new place before it leaves the old
 * one, and the entry wins while it stands in both. Whoever takes a link out
 * of an entry writes the row first, even when it holds the link already:
 * another DM who prepared the same and is refused then finds the row changed
 * and can't take it back. `anew`: the entry is stored also when it says the
 * same, so whoever read it before is refused.
 */
export async function storeWorldNode(
  campaignId: string,
  id: string,
  visibility: 'party' | 'gm',
  payload: WorldNodePayload,
  { open, hidden }: SplitLinks,
  previous: WorldNode | null,
  keys: CampaignKeys,
  identity: Identity,
  anew = false,
): Promise<void> {
  const before = previous?.links ?? null;
  // A link on its way back into the entry stays in the row until the entry holds it
  const during = { ...hidden };
  for (const field of LINK_FIELDS) if (open[field] && before) during[field] = before[field];
  const leaving = stillNamed(LINK_FIELDS, hidden, previous?.stored);
  const row = leaving || isScattered(before) || !sameLinks(during, before ?? NO_LINKS) ? await writeLinks(campaignId, id, during, before, keys, identity) : null;
  try {
    if (row) await emptyOthers(campaignId, id, row, keys, identity);
    if (anew || !previous || !sameEntry(previous, visibility, payload, open)) await storeEntry(campaignId, id, visibility, { ...payload, ...open }, previous, keys, identity);
  } catch (err) {
    // Somebody else changed the entry: what it says now must not meet the links meant for ours
    if (row && refused(err)) await writeLinks(campaignId, id, before ?? NO_LINKS, row, keys, identity).catch((undoErr: unknown) => console.error('[world] Taking hidden links back failed:', undoErr));
    throw err;
  }
  if (sameLinks(during, hidden)) return;
  // Left over it changes nothing; the DM automat clears it (reconcileLinks.ts)
  await writeLinks(campaignId, id, hidden, row ?? before, keys, identity).catch((err: unknown) => console.error('[world] Clearing hidden links failed:', err));
}

/** What a save writes where: every link and tie at those who may know it */
function planSave(input: WorldNodeInput, id: string, previous: WorldNode | null, visibilityOf: VisibilityOf, options: SaveWorldOptions) {
  // Ties a form entered, or those of the rows, which follow who reads the entry
  const ties = input.ties ? (hasTies(input.type) ? cleanTies(input.ties, id) : NO_TIES) : previous?.tieRows ? mergeTies(tiesInRows(previous.tieRows)) : null;
  const { rankMarks } = options;
  const stored = mergeTies([...(previous?.tieRows?.party.map((row) => row.ties) ?? []), previous?.tiesWithout ?? NO_TIES]);
  const tiesNow = { ...stored, ranks: stored.ranks.filter((rank) => !rankMarks?.get(rank)) };
  // Who bears a rank only the caller knows: opened without asking, an organization shows none
  const isHiddenRank = options.isHiddenRank ?? (!previous ? () => false : previous.visibility === 'gm' && input.visibility !== 'gm' ? () => true : hiddenRanks(previous, []));
  const splitOfTies = ties && splitTies(input.visibility, ties, tiesNow, visibilityOf, (rank) => rankMarks?.get(rank) ?? isHiddenRank(rank));
  const before = previous ? { parentId: previous.payload.parentId, ties: previous.ties ?? NO_TIES } : null;
  // A caller without ties who names another link means that one
  const mirrors = splitOfTies && (!options.rowLocked || input.ties) && hasTies(input.type) && (input.ties || input.parentId === before?.parentId);
  const parentId = mirrors ? mirrorOf(input.visibility === 'gm' ? splitOfTies.hidden : splitOfTies.open, before) : input.parentId;
  const links: NodeLinks = { parentId: parentId && parentId !== id ? parentId : null, wikiId: input.wikiId ?? null };
  const isShown = !links.wikiId || visibilityOf(links.wikiId) === 'party';
  const isOpening = previous?.visibility === 'gm' && input.visibility === 'party';
  const follows = previous !== null && isKeyedRowId(id);
  /** What is to be noted about its readers (opened.ts); null: nothing new */
  let opened: boolean | null = null;
  if (follows && options.readers === 'decided' && input.visibility === 'party' && (isOpening || !isShown)) opened = true;
  else if (previous?.opened && (isOpening || input.visibility === 'gm')) opened = false;
  return { ties, splitOfTies, links, split: splitLinks(input.visibility, links, previous?.stored ?? null, visibilityOf), opened, needsNote: follows && isOpening && !isShown };
}

/**
 * Whether a writer who may not change what only DM roles know of an entry
 * every member reads (`rowLocked`) can store it like this: that part stays as
 * it is. All ties of an entry for DM roles are theirs, so there he may.
 */
function fitsLocked({ visibility, ties }: WorldNodeInput, { split, splitOfTies, needsNote }: ReturnType<typeof planSave>, previous: WorldNode | null): boolean {
  // Without a note it would close again with the next run
  if (needsNote) return false;
  if (!fitsWithoutRow(split, previous)) return false;
  if (!ties || !splitOfTies) return true;
  if (previous && previous.visibility !== visibility) return false;
  return visibility === 'gm' || sameTies(splitOfTies.hidden, mergeTies((previous?.tieRows?.gm ?? []).map((row) => row.ties)));
}

/** The same question before anything is written (the assistant checks a whole plan) */
export const canSaveLocked = (input: WorldNodeInput, previous: WorldNode | null, visibilityOf: VisibilityOf, options: SaveWorldOptions = {}): boolean =>
  fitsLocked(input, planSave(input, previous?.id ?? input.id ?? '', previous, visibilityOf, { ...options, rowLocked: true }), previous);

/**
 * Creates a node, or stores a new version of `previous` (DM roles). Returns
 * its id. Links to what players can't read go into a row for DM roles.
 */
export async function saveWorldNode(entered: WorldNodeInput, previous: WorldNode | null, keys: CampaignKeys, identity: Identity, options: SaveWorldOptions = {}): Promise<string> {
  let input = entered;
  const title = input.title.trim();
  const summary = (input.summary ?? '').trim();
  if (!title || title.length > WORLD_LIMITS.title || summary.length > WORLD_LIMITS.summary) throw new WorldNodeError('invalid');
  const id = previous?.id ?? input.id ?? uuidV7();
  let readers = options.visibilityOf;
  if (!readers && input.visibility === 'party' && (input.ties || previous?.tieRows || input.parentId || input.wikiId)) {
    const known = await contentVisibility(input.campaignId);
    readers = (target) => known.get(target);
  }
  if (options.readers === 'silent' && previous && readers && followsArticle(previous, readers)) input = { ...input, visibility: 'gm' };
  const plan = planSave(input, id, previous, readers ?? (() => undefined), options);
  const { ties, splitOfTies, links, split, opened } = plan;
  // No form knows these yet (plan 20261224_plan_world_tree.md, phase 4): what the entry holds stays
  const { image, memberOf } = previous?.payload ?? {};
  const payload = keepAiMark<WorldNodePayload>({ v: 1, title, type: input.type, summary, ...links, ...(image ? { image } : {}), ...(memberOf ? { memberOf } : {}), ...(input.ai !== undefined ? { ai: input.ai } : {}) }, previous?.payload);
  if (options.rowLocked && !fitsLocked(input, plan, previous)) throw new HiddenLinksError('hidden-links');
  if (options.rowLocked && !input.ties) {
    await storeEntry(input.campaignId, id, input.visibility, { ...payload, ...split.open }, previous, keys, identity);
    return id;
  }
  // Noted before the entry opens: a run in between would close it again
  const isNoted = opened !== null && input.visibility === 'party' && (await noteOpened(input.campaignId, id, opened, keys, identity));
  const storeNode = async () => {
    if (options.rowLocked) return void (await storeEntry(input.campaignId, id, input.visibility, { ...payload, ...split.open }, previous, keys, identity));
    await storeWorldNode(input.campaignId, id, input.visibility, payload, split, previous, keys, identity, isNoted);
  };
  const storeItsTies = async () => {
    if (!ties || !splitOfTies) return;
    // Without a row members read what the entry itself names from now on
    const kindOf = (target: string) => (ties.places.includes(target) ? 'city' : 'organization');
    const without = tiesBefore(input.type, split.open.parentId, kindOf);
    await storeTies({ campaignId: input.campaignId, of: { kind: 'world', id }, split: splitOfTies, rows: previous?.tieRows, without, hidden: input.visibility === 'gm' }, keys, identity);
  };
  // Ties never belong to an entry their readers don't know: a new or opened one goes first, one that is hidden last
  const entryFirst = !previous || (previous.visibility === 'gm' && input.visibility === 'party');
  try {
    for (const step of entryFirst ? [storeNode, storeItsTies] : [storeItsTies, storeNode]) await step();
  } catch (err) {
    // A note that was set stays: another DM who opens the entry may count on it, and on one for DM roles it changes nothing
    if (isNoted && opened === false && refused(err)) await noteOpened(input.campaignId, id, true, keys, identity).catch((undoErr: unknown) => console.error('[world] Putting a note back failed:', undoErr instanceof ContentRequestError ? undoErr.status : 'unknown'));
    throw err;
  }
  // Left over on one for DM roles it changes nothing, and goes when that opens again
  if (opened === false && input.visibility === 'gm') await noteOpened(input.campaignId, id, false, keys, identity).catch((err: unknown) => console.error('[world] Clearing a note failed:', err instanceof ContentRequestError ? err.status : 'unknown'));
  return id;
}

const wordsOf = ({ title, type, summary, ai, image, memberOf }: WorldNodePayload): string => JSON.stringify([title, type, summary, ai ?? null, image ?? null, memberOf ?? null]);

/** Nothing in the entry itself would change: its time and version then stay, also when a hidden link or tie changes */
function sameEntry(previous: WorldNode, visibility: 'party' | 'gm', payload: WorldNodePayload, open: NodeLinks): boolean {
  if (!previous.stored || !previous.handle || previous.record?.rekeyRequired || previous.visibility !== visibility) return false;
  return sameLinks(open, previous.stored) && wordsOf(payload) === wordsOf(previous.payload);
}

/** Deletes a node with its hidden links and ties; a row left behind belongs to nothing and is never shown */
export async function deleteWorldNode(campaignId: string, node: Pick<WorldNode, 'id' | 'links' | 'tieRows'>): Promise<void> {
  await deleteCampaignContent(campaignId, node.id);
  const rows = [...(node.links ? [node.links, ...node.links.others] : []), ...(node.tieRows ? [...node.tieRows.gm, ...node.tieRows.party] : [])];
  for (const { handle } of rows) await deleteCampaignContent(campaignId, handle.id).catch((err: unknown) => console.error('[world] Deleting hidden links failed:', err));
}

/** Stores the links of a person; without any link the row is deleted */
export async function saveWorldSecret(
  campaignId: string,
  worldId: string,
  links: Pick<WorldSecretPayload, 'npcId' | 'statBlock'>,
  previous: OpenWorldSecret | null,
  keys: CampaignKeys,
  identity: Identity,
): Promise<void> {
  if (!links.npcId && !links.statBlock) {
    if (previous) await deleteCampaignContent(campaignId, previous.id);
    return;
  }
  if (previous && previous.payload.npcId === links.npcId && JSON.stringify(previous.payload.statBlock) === JSON.stringify(links.statBlock)) return;
  const payload: WorldSecretPayload = { v: 1, worldId: worldId.toLowerCase(), npcId: links.npcId, statBlock: links.statBlock };
  await saveWithRetry(() => saveCampaignContent(WORLD_CONTENT, { campaignId, kind: 'world_secret', visibility: 'gm', payload, ...(previous ? { previous: previous.handle } : { id: uuidV7() }) }, keys, identity));
}

/** Whether hidden and open places stand where `split` puts them */
export const whereaboutsInPlace = (current: OpenWhereabouts, { open, hidden }: SplitWhereabouts): boolean =>
  sameWhereabouts(open, current.stored ?? EMPTY_WHEREABOUTS) && samePlaces(hidden, current.hidden?.places ?? NO_PLACES);

/** Whether the row everyone reads names a party or character at a place that belongs into the hidden row */
export const stillPlaced = (stored: WhereaboutsPayload | null, hidden: HiddenPlaces): boolean =>
  Object.keys(hidden.parties).some((id) => stored?.parties[id]) || Object.keys(hidden.characters).some((id) => stored?.characters[id]);

/**
 * Stores both rows in an order in which no interruption loses a place or
 * shows a hidden one: a place is written to the hidden row before it leaves
 * the open one, and leaves the hidden row only after the open one is stored.
 */
export async function storeWhereabouts(campaignId: string, { open, hidden }: SplitWhereabouts, current: OpenWhereabouts, keys: CampaignKeys, identity: Identity): Promise<OpenWhereabouts> {
  const dm = keys.keys.dm;
  if (!dm) throw new WorldNodeError('keys-missing');
  const before = current.hidden?.places ?? NO_PLACES;
  // A second row beside one these keys don't open would leave two that say different things
  if (current.closed && !current.hidden && (current.stored?.apart || !samePlaces(hidden, NO_PLACES))) throw new WorldNodeError('keys-missing');
  let row = current.hidden && { handle: current.hidden.handle, rekey: current.hidden.rekey };
  const writeHidden = async (places: HiddenPlaces) => {
    row = { handle: await writeKeyedRow(campaignId, { kind: 'world_secret', visibility: 'gm', payload: { v: 1, whereabouts: places } }, row, () => whereaboutsRowId(campaignId, 'hidden', dm.key), keys, identity), rekey: false };
  };
  const during: HiddenPlaces = { parties: { ...before.parties, ...hidden.parties }, characters: { ...before.characters, ...hidden.characters } };
  // Also when the row holds the place already: another DM who prepared the same and is refused then can't take it back
  const leaving = stillPlaced(current.stored, hidden);
  const hiding = leaving || !samePlaces(during, before);
  if (hiding) await writeHidden(during);
  // The open row is stored first also when it names the place already: another DM who is still hiding it is refused then
  const clearing = !samePlaces(during, hidden);
  let { stored, handle } = current;
  if (!current.handle || current.handle.withheld || clearing || !sameWhereabouts(open, current.stored ?? EMPTY_WHEREABOUTS)) {
    const at = current.handle ? { previous: current.handle } : { id: await whereaboutsRowId(campaignId, 'open', dm.key) };
    try {
      handle = await saveWithRetry(() => saveCampaignContent(WORLD_CONTENT, { campaignId, kind: 'whereabouts', visibility: 'party', payload: open, ...at }, keys, identity));
      stored = open;
    } catch (err) {
      // Somebody else moved them: what the open row says now must not meet the places meant for ours
      if (hiding && refused(err)) await writeHidden(before).catch((undoErr: unknown) => console.error('[world] Taking hidden places back failed:', undoErr instanceof ContentRequestError ? undoErr.status : 'unknown'));
      throw err;
    }
  }
  if (clearing) await writeHidden(hidden);
  return { ...current, whereabouts: mergeWhereabouts(open, hidden), stored, handle, hidden: row && { ...row, places: hidden } };
}

/** DM roles: stores where parties and characters are; `current` as it was loaded. Returns how they are stored now */
export async function saveWhereabouts(campaignId: string, whereabouts: WhereaboutsPayload, current: OpenWhereabouts, keys: CampaignKeys, identity: Identity): Promise<OpenWhereabouts> {
  const known = await contentVisibility(campaignId);
  return storeWhereabouts(campaignId, splitWhereabouts(whereabouts, current.stored, (id) => known.get(id)), current, keys, identity);
}
