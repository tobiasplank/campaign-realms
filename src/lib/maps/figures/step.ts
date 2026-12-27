/**
 * One step of the figures of a map in a DM's browser (plan
 * 20261227_plan_map_figures.md, sections 5.1 to 5.5): players' open moves are
 * taken over, the DM's own changes come on top, and from the result and the
 * fog follows the copy of every group. The server takes all of it or nothing
 * and only when nobody was faster; then everything is loaded and made anew.
 */
import type { CampaignKeys } from '../../campaign/keys';
import { ContentRequestError, deleteCampaignContent, fetchCampaignContent, openCampaignContent, requestContentRow, saveCampaignContent } from '../../campaignContent/client';
import { saveWithRetry } from '../../campaignContent/library';
import type { Identity } from '../../crypto/identity';
import { fetchNpcs, openNpcSection } from '../../npcs/client';
import { fetchUnlockRecipients, type UnlockRecipientsResponse } from '../../campaignContent/unlocks';
import { FogRequestError, sendFogs } from '../fog/client';
import { showsPoint, shownCells } from '../fog/mask';
import type { GroupFog as StoredFog } from '../fog/store';
import type { SealedFog } from '../fog/wire';
import type { Point } from '../grid';
import { BOARD_CONTENT } from '../kinds';
import type { OpenMap } from '../marksStore';
import { boardJson, isFull } from './board';
import { changed, type FigureChange } from './changes';
import { fetchBoard, sendFigures, type BoardState } from './client';
import { EMPTY_BOARD, type Board, type Figure } from './figure';
import { newBoardHead, type BoardHead } from './head';
import { onWholeMap, takenOver, type GroupMoves, type OpenMove } from './moves';
import { openBoard, openCopy, openMove, sealBoard, sealCopy, tagsOf } from './seal';
import { groupSees, lostSight, sameSeen, seenFigures, withBeginning, type GroupFog, type KnownNpcs } from './seen';
import { TAKEN_MAX, type SaveFigures, type SealedCopy } from './wire';

/** Changes, or what makes them from the newest figures: called again for every try, so nothing rests on what a page read earlier */
export type FigureChanges = readonly FigureChange[] | ((figures: readonly Figure[]) => readonly FigureChange[]);
const changesFor = (changes: FigureChanges, figures: readonly Figure[]): readonly FigureChange[] => (typeof changes === 'function' ? changes(figures) : changes);

export interface FigureAccess {
  campaignId: string;
  keys: CampaignKeys;
  identity: Identity;
}

/** What a step needs besides the figures, loaded anew for every try */
export interface FigureSource {
  mapId: string;
  /** The map as the server has it; null when it is gone or closed */
  map: () => Promise<OpenMap | null>;
  /** The fog of all groups */
  groups: (map: OpenMap) => Promise<{ fogs: readonly StoredFog[]; locked: readonly string[] }>;
}

/** This browser can't read something the copies need, so it stores none; another one may */
export class FiguresUnreadableError extends Error {
  constructor() {
    super('figures unreadable');
    this.name = 'FiguresUnreadableError';
  }
}
/** The map holds no more figures; nothing was stored */
export class FiguresFullError extends Error {
  constructor() {
    super('figures full');
    this.name = 'FiguresFullError';
  }
}

const isConflict = (err: unknown): boolean => (err instanceof FogRequestError || err instanceof ContentRequestError) && err.status === 409;
/** Whether nothing was stored for certain; without an answer it may have gone through */
const surelyRefused = (err: unknown): boolean => !(err instanceof FogRequestError) || (err.status >= 400 && err.status < 500);

/** One copy to be made: the map itself without fog, otherwise a view */
interface Sheet {
  id: string;
  /** Revision of its fog after this step */
  revision: number | null;
  /** Null for a map without fog */
  fog: GroupFog | null;
  /** Nobody gets it: fog lies on the map, but no group has any yet */
  closed: boolean;
  own: ReadonlySet<string>;
  /** Base64 key with this number; null when it is gone, undefined when this browser hasn't got it yet */
  keyOf: (number: number) => string | null | undefined;
  /** Number of the key that seals now */
  newest: number;
}

const inGroup = (group: string, { characters, memberships }: UnlockRecipientsResponse): Set<string> => {
  const own = new Set(group.startsWith('c:') ? [group.slice(2)] : memberships.filter(({ partyId, status }) => status === 'active' && group === `p:${partyId}`).map(({ characterId }) => characterId));
  return new Set(characters.map(({ characterId }) => characterId).filter((id) => own.has(id)));
};

const wholeMap = ({ id, map: { payload } }: OpenMap, people: UnlockRecipientsResponse): Sheet => ({
  id,
  revision: null,
  fog: null,
  closed: payload.fog !== undefined,
  own: new Set(people.characters.map(({ characterId }) => characterId)),
  keyOf: () => payload.picture.key,
  newest: 0,
});

function sheetsOf(open: OpenMap, fogs: readonly StoredFog[], people: UnlockRecipientsResponse): Sheet[] {
  const { fog } = open.map.payload;
  if (!fog || fogs.length === 0) return [wholeMap(open, people)];
  return fogs.map(({ view, group, revision, fog: { stored }, head: { payload: { first, keys } } }) => ({
    id: view,
    revision,
    fog: { mask: stored, shift: fog.shift },
    closed: false,
    own: inGroup(group, people),
    keyOf: (number) => (number < first ? null : keys[number - first]),
    newest: first + keys.length - 1,
  }));
}

/** Where a move may lead, asked as the copy counts */
function openTo(sheet: Sheet, { map: { payload: { picture } } }: OpenMap): (point: Point) => boolean {
  const { fog } = sheet;
  if (!fog) return ({ x, y }) => x >= 0 && y >= 0 && x <= picture.width && y <= picture.height;
  const shown = shownCells(fog.mask);
  return (point) => showsPoint(fog.mask, shown, onWholeMap(point, fog.shift));
}

async function openMoves(campaignId: string, sheet: Sheet, { moves }: BoardState['copies'][number]): Promise<OpenMove[]> {
  return Promise.all(
    moves.map(async ({ id, character, key: number, at, iv, ciphertext }) => {
      const key = sheet.keyOf(number);
      return { id, characterId: character, at: Date.parse(at), put: key === undefined ? 'locked' : key === null ? null : await openMove(key, campaignId, sheet.id, character, { iv, ciphertext }) };
    }),
  );
}

/** Names of the NPCs on the map as players know them; one whose card can't be read is missing. Null when none stands there. */
async function npcsOn({ campaignId, keys, identity }: FigureAccess, figures: readonly Figure[]): Promise<{ known: KnownNpcs; all: ReadonlySet<string> } | null> {
  const wanted = new Set(figures.flatMap(({ of }) => (of.kind === 'npc' ? [of.id] : [])));
  if (wanted.size === 0) return null;
  const list = await fetchNpcs(campaignId);
  const known = new Map<string, string | null>();
  await Promise.all(
    list.records.filter(({ id }) => wanted.has(id)).map(async (record) => {
      if (!record.settings.revealed) return void known.set(record.id, null);
      const card = await openNpcSection(record, 'card', list, keys, identity);
      if (card.ok) known.set(record.id, card.value.name);
    }),
  );
  return { known, all: new Set(list.records.map(({ id }) => id)) };
}

/** The head of a board; it never changes, so the shared copy will do */
async function headOf({ campaignId, keys, identity }: FigureAccess, id: string, mapId: string): Promise<BoardHead> {
  const record = (await fetchCampaignContent(campaignId, ['map_board'])).find((row) => row.id === id) ?? (await requestContentRow(campaignId, id));
  const head = record && (await openCampaignContent(BOARD_CONTENT, record, keys, identity));
  if (!head?.ok || head.value.payload.map !== mapId) throw new FiguresUnreadableError();
  return head.value.payload;
}

interface StepInput {
  open: OpenMap;
  state: BoardState;
  head: BoardHead;
  /** Of the head */
  id: string;
  fogs: readonly StoredFog[];
  changes: FigureChanges;
  /** A stroke of the fog that is stored with it; `fogs` stand as after it */
  stroke: SealedFog[] | null;
  dropMoves: boolean;
}

/** The players' moves on every copy of the map */
const movesOn = (campaignId: string, open: OpenMap, sheets: readonly Sheet[], people: UnlockRecipientsResponse, rows: ReadonlyMap<string, BoardState['copies'][number]>): Promise<GroupMoves[]> =>
  Promise.all(
    // The copy of the whole map still lies there when a group gets the first fog
    [...sheets, ...(sheets.some((sheet) => sheet.id === open.id) ? [] : [wholeMap(open, people)])].flatMap((sheet) => {
      const row = rows.get(sheet.id);
      return row ? [openMoves(campaignId, sheet, row).then((moves) => ({ sheet: sheet.id, own: sheet.own, isOpen: openTo(sheet, open), moves, ...(sheet.fog ? { shift: sheet.fog.shift } : {}) }))] : [];
    }),
  );

export interface ReadBoard {
  /** Zero while the map has no board */
  revision: number;
  /** With players' moves that nobody has taken over yet */
  figures: readonly Figure[];
  /** Whether any group sees a figure, wherever it stands; characters of a group show to it also in fog */
  seen: (figure: Figure) => boolean;
}

/** The figures of a map as a DM role sees them now; stores nothing. Null when the map is gone. */
export async function readFigures(access: FigureAccess, source: FigureSource): Promise<ReadBoard | null> {
  const { campaignId } = access;
  const state = await fetchBoard(campaignId, source.mapId);
  if (!state.board) return { revision: 0, figures: [], seen: () => true };
  const open = await source.map();
  if (!open) return null;
  const { revision } = state.board;
  const board = await openBoard((await headOf(access, state.board.id, open.id)).key, { campaignId, mapId: open.id, revision }, state.board);
  if (!board) throw new FiguresUnreadableError();
  const fogged = open.map.payload.fog !== undefined;
  // Most maps have neither fog nor open moves, and then the board says it all
  if (!fogged && state.copies.every(({ moves }) => moves.length === 0)) return { revision, figures: board.figures, seen: ({ kept }) => !kept };
  const [{ fogs }, people] = await Promise.all([source.groups(open), fetchUnlockRecipients(campaignId)]);
  const sheets = sheetsOf(open, fogs, people);
  const sees = sheets.filter(({ closed }) => !closed).map((sheet) => groupSees(sheet.fog, sheet.own));
  const { figures } = takenOver(board.figures, await movesOn(campaignId, open, sheets, people, new Map(state.copies.map((row) => [row.sheet, row]))));
  return { revision, figures, seen: (figure) => sees.some((group) => group(figure)) };
}

/** The next step, or null when everything is in line; `board` as it is then */
async function nextStep(access: FigureAccess, { open, state, head, id, fogs, changes, stroke, dropMoves }: StepInput): Promise<{ board: Board; step: SaveFigures | null }> {
  const { campaignId } = access;
  const mapId = open.id;
  const revision = state.board?.revision ?? 0;
  const before = state.board ? await openBoard(head.key, { campaignId, mapId, revision }, state.board) : EMPTY_BOARD;
  if (!before) throw new FiguresUnreadableError();
  // After the board: whoever hides a name or takes somebody out stores a newer board after it, and this step is refused
  const people = await fetchUnlockRecipients(campaignId);
  const sheets = sheetsOf(open, fogs, people);
  const rows = new Map(state.copies.map((row) => [row.sheet, row]));

  const groups = await movesOn(campaignId, open, sheets, people, rows);
  const { figures: moved, taken } = takenOver(before.figures, groups);
  let figures = moved;
  for (const change of changesFor(changes, moved)) {
    if (isFull(figures, change)) throw new FiguresFullError();
    figures = changed(figures, change);
  }
  const npcs = await npcsOn(access, figures);
  // Characters who left the campaign, changed sides or were deleted
  const pcs = new Set(people.characters.map(({ characterId }) => characterId));
  const here = figures.filter(({ of }) => (of.kind === 'character' ? pcs.has(of.id) : of.kind !== 'npc' || npcs?.all.has(of.id) !== false));
  if (here.length !== figures.length) figures = here;

  let board: Board = { ...before, figures };
  const copies: SealedCopy[] = [];
  let news = false;
  for (const sheet of [...sheets].sort((one, other) => (one.id < other.id ? -1 : 1))) {
    const row = rows.get(sheet.id);
    const [sees, key] = [groupSees(sheet.fog, sheet.own), sheet.keyOf(sheet.newest)];
    const readable = row && sheet.keyOf(row.key);
    const old = row && readable ? await openCopy(readable, campaignId, sheet.id, row) : null;
    const make = async (from: Board) => {
      const seen = sheet.closed ? [] : seenFigures(from.figures, sheet.fog, sheet.own, npcs?.known ?? new Map(), await tagsOf(head.key, from.figures.filter(sees), sheet.id, from.begun));
      if (!seen || !key) throw new FiguresUnreadableError();
      return seen;
    };
    // Without a readable copy in force nobody can tell what players knew: all of it counts as lost
    const next = old ? lostSight(board, sheet.id, old, await tagsOf(head.key, board.figures.filter((figure) => !sees(figure)), sheet.id, board.begun), sees) : withBeginning(board, sheet.id);
    const seen = await make(next);
    if (seen.length === 0) {
      // The next copy begins anew anyway, so nothing is counted here
      news ||= row !== undefined;
      copies.push({ sheet: sheet.id, fog: sheet.revision, seen: {} });
      continue;
    }
    board = next;
    if (row && old && !row.shut && row.key === sheet.newest && sameSeen(seen, old)) {
      copies.push({ sheet: sheet.id, fog: sheet.revision, seen: null });
      continue;
    }
    news = true;
    copies.push({ sheet: sheet.id, fog: sheet.revision, seen: { key: sheet.newest, ...(await sealCopy(key ?? '', campaignId, sheet.id, seen)) } });
  }

  const names = [mapId, ...fogs.map(({ view }) => view)];
  const same = JSON.stringify(boardJson(board, names)) === JSON.stringify(boardJson(before, Object.keys(before.begun)));
  if (!stroke && !news && same && taken.length === 0) return { board, step: null };
  const next = { campaignId, mapId, revision: revision + 1 };
  const { iv, ciphertext } = await sealBoard(head.key, next, board, names);
  return { board, step: { mapId, board: { id, revision: next.revision, iv, ciphertext }, copies, taken: taken.slice(0, TAKEN_MAX), fog: stroke, dropMoves } };
}

const TRIES_MAX = 5;
/** Another time in every browser, so that two of them don't meet again and again */
const pause = (tries: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, tries * (50 + Math.random() * 150)));

/**
 * Applies the changes to the newest figures of a map and stores them with
 * everything that follows; with no changes it only brings copies and players'
 * moves in line. Answers the figures as stored. A map without figures stays
 * without a board until one is placed.
 */
export async function storeFigures(access: FigureAccess, source: FigureSource, changes: FigureChanges): Promise<Board> {
  const { campaignId, keys, identity } = access;
  const { mapId } = source;
  for (let tries = 1; ; tries += 1) {
    const state = await fetchBoard(campaignId, mapId);
    const first = state.board ? [] : changesFor(changes, []);
    if (!state.board && !first.some((change) => change.do === 'place')) return EMPTY_BOARD;
    const open = await source.map();
    if (!open) throw new FogRequestError(404, '');
    const { fogs, locked } = await source.groups(open);
    if (locked.length > 0) throw new FiguresUnreadableError();
    let made: string | null = null;
    try {
      let [id, head] = [state.board?.id, state.board && (await headOf(access, state.board.id, mapId))];
      if (!id || !head) {
        const payload = newBoardHead(mapId);
        if (first.some((change) => isFull([], change))) throw new FiguresFullError();
        made = (await saveWithRetry(() => saveCampaignContent(BOARD_CONTENT, { campaignId, kind: 'map_board', visibility: 'gm', payload }, keys, identity))).id;
        [id, head] = [made, payload];
      }
      // From the second try on: nobody can hold up a DM by dragging
      const { board, step } = await nextStep(access, { open, state, head, id, fogs, changes, stroke: null, dropMoves: tries > 1 });
      if (step) await sendFigures(campaignId, step);
      return board;
    } catch (err) {
      // A head nobody uses would only wait for the nightly run
      if (made && surelyRefused(err)) await deleteCampaignContent(campaignId, made).catch(() => undefined);
      if (!isConflict(err) || tries >= TRIES_MAX) throw err;
    }
    await pause(tries);
  }
}

/** Tries of a stroke: whoever draws loads the fog itself anew when it was the fog that changed */
const STROKE_TRIES_MAX = 3;

/**
 * Stores a stroke of the fog, with the figures if the map has any: whoever is
 * covered by it is gone for players in the same step. `after` are the fogs of
 * the groups it changes. Covering a map never fails for a figure: whatever goes
 * wrong with them (unreadable, NPCs or groups that don't load, others who are
 * always faster) ends in the fog alone, and the server gives players of these
 * groups no figures until somebody stores them again. What is wrong with the
 * fog itself comes back from there as it does without figures.
 */
export async function storeStroke(access: FigureAccess, source: FigureSource, open: OpenMap, stroke: SealedFog[], after: readonly StoredFog[]): Promise<void> {
  const { campaignId } = access;
  for (let tries = 1; tries <= STROKE_TRIES_MAX; tries += 1) {
    try {
      const state = await fetchBoard(campaignId, open.id);
      if (!state.board) break;
      return await sendFigures(campaignId, await strokeStep(access, source, { open, state, id: state.board.id, stroke, after, dropMoves: tries > 1 }));
    } catch (err) {
      if (isConflict(err) && tries < STROKE_TRIES_MAX) continue;
      console.error('[maps] Storing fog without the figures:', err instanceof FogRequestError ? err.status : err instanceof Error ? err.name : 'unknown');
      break;
    }
  }
  return sendFogs(campaignId, open.id, stroke);
}

async function strokeStep(access: FigureAccess, source: FigureSource, { after, ...input }: Pick<StepInput, 'open' | 'state' | 'id' | 'dropMoves'> & { stroke: SealedFog[]; after: readonly StoredFog[] }): Promise<SaveFigures> {
  const { fogs, locked } = await source.groups(input.open);
  if (locked.length > 0) throw new FiguresUnreadableError();
  const changing = new Set(after.map(({ view }) => view));
  const head = await headOf(access, input.id, input.open.id);
  const { step } = await nextStep(access, { ...input, head, fogs: [...fogs.filter(({ view }) => !changing.has(view)), ...after], changes: [] });
  // With a stroke there is always one
  if (!step) throw new FiguresUnreadableError();
  return step;
}
