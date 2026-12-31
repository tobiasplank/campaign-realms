/**
 * What lies on the table (plan 20261221_plan_next_stage/07b, step 1): one row
 * per campaign that every member reads, so it never holds anything not
 * everyone may see. And the queue, one row only DM roles read. Pure functions;
 * store.ts saves what they return.
 */
import { hasOnly, isUuid } from '../validate';
import { samePart, type MapPart, type MapPiece } from './mapPiece';
import type { PaperPiece } from './paper';
import { parseShown, parseStagePiece, type Shown, type StagePiece } from './piece';

export const STAGE_LIMITS = { today: 40, queue: 100 } as const;

/** Without a play session "today" ends after this time */
const TODAY_MS = 12 * 60 * 60 * 1000;

/** Content kind `stage`, visibility `party` */
export interface StagePayload {
  v: 1;
  shown: Shown | null;
  /** Play session `today` belongs to; null outside of sessions */
  session: string | null;
  /** The pictures that were shown, the newest first; never a quest, document or map */
  today: StagePiece[];
}

/** Content kind `stage_queue`, visibility `gm`: rows in the order they are to be shown */
export interface StageQueuePayload {
  v: 1;
  items: string[];
}

export const EMPTY_STAGE: StagePayload = { v: 1, shown: null, session: null, today: [] };
export const EMPTY_QUEUE: StageQueuePayload = { v: 1, items: [] };

export function parseStage(value: Record<string, unknown>): StagePayload | null {
  if (!hasOnly(value, ['v', 'shown', 'session', 'today'])) return null;
  const shown = value.shown === null ? null : parseShown(value.shown);
  if (value.shown !== null && !shown) return null;
  if (value.session !== null && !isUuid(value.session)) return null;
  if (!Array.isArray(value.today) || value.today.length > STAGE_LIMITS.today) return null;
  const today = value.today.map(parseStagePiece);
  if (!today.every((piece): piece is StagePiece => piece !== null)) return null;
  return { v: 1, shown, session: value.session, today };
}

export function parseStageQueue(value: Record<string, unknown>): StageQueuePayload | null {
  if (!hasOnly(value, ['v', 'items']) || !Array.isArray(value.items) || value.items.length > STAGE_LIMITS.queue) return null;
  if (!value.items.every(isUuid) || new Set(value.items).size !== value.items.length) return null;
  return { v: 1, items: [...value.items] };
}

/** What was shown today, for the running session (null: none runs); a list of another session is over */
export function shownToday({ session, today }: StagePayload, running: string | null, now: Date): StagePiece[] {
  if (session !== running) return [];
  return running ? today : today.filter(({ at }) => now.getTime() - Date.parse(at) < TODAY_MS);
}

/**
 * Puts a piece on the table and to the front of what was shown today. Shown
 * `once` it lies only on the table: as soon as something else does or the
 * table is cleared, the row everyone reads holds neither its file nor its key.
 * Quests, documents and maps are always shown like that.
 */
export function show(stage: StagePayload, piece: Shown, running: string | null, now: Date, once = false): StagePayload {
  const before = shownToday(stage, running, now).filter(({ id }) => id !== piece.id);
  return { v: 1, shown: piece, session: running, today: once || piece.type !== 'picture' ? before : [piece, ...before].slice(0, STAGE_LIMITS.today) };
}

/** Another page of the paper that lies there; when something else does by now, nothing changes */
export const turned = (stage: StagePayload, piece: PaperPiece): StagePayload =>
  stage.shown?.type === 'paper' && stage.shown.id === piece.id && stage.shown.page !== piece.page ? { ...stage, shown: { ...piece, at: stage.shown.at } } : stage;

/** The same map as it is now: the part everyone looks at stays. When something else lies there by now, nothing changes */
export function renewed(stage: StagePayload, piece: MapPiece): StagePayload {
  if (stage.shown?.type !== 'map' || stage.shown.id !== piece.id) return stage;
  const { at, part } = stage.shown;
  return { ...stage, shown: { ...piece, at, ...(part ? { part } : {}) } };
}

/** Another part of the map that was shown `at` this moment; null for all of it */
export function aimed(stage: StagePayload, at: string, part: MapPart | null): StagePayload {
  if (stage.shown?.type !== 'map' || stage.shown.at !== at || samePart(stage.shown.part, part ?? undefined)) return stage;
  const { part: _before, ...piece } = stage.shown;
  return { ...stage, shown: part ? { ...piece, part } : piece };
}

/** Clears the table; what was shown today stays readable */
export const clearTable = (stage: StagePayload): StagePayload => ({ ...stage, shown: null });

/** New words for a piece that lies on the table or was shown today */
export function reworded(stage: StagePayload, id: string, line: string | undefined): StagePayload {
  const onTable = stage.shown?.type === 'picture' ? stage.shown : null;
  if (![onTable, ...stage.today].some((piece) => piece?.id === id && piece.line !== line)) return stage;
  const change = ({ line: _before, ...piece }: StagePiece): StagePiece => (line === undefined ? piece : { ...piece, line });
  return { ...stage, shown: onTable?.id === id ? change(onTable) : stage.shown, today: stage.today.map((piece) => (piece.id === id ? change(piece) : piece)) };
}

/** Out of what was shown today, but still on the table if it lies there: from now on it is shown only once */
export const onlyOnTable = (stage: StagePayload, id: string): StagePayload =>
  stage.today.some((piece) => piece.id === id) ? { ...stage, today: stage.today.filter((piece) => piece.id !== id) } : stage;

/** Without a piece anywhere, so the row everyone reads holds neither its file nor its key: before it is deleted, or when it was shown by mistake */
export const withoutPiece = (stage: StagePayload, id: string): StagePayload =>
  isOnStage(stage, id) ? { ...stage, shown: stage.shown?.id === id ? null : stage.shown, today: stage.today.filter((piece) => piece.id !== id) } : stage;

export const isOnStage = ({ shown, today }: StagePayload, id: string): boolean => shown?.id === id || today.some((piece) => piece.id === id);

/** Adds a row at the end; one that stands there already stays where it is */
export const queued = (queue: StageQueuePayload, id: string): StageQueuePayload =>
  queue.items.includes(id) || queue.items.length >= STAGE_LIMITS.queue ? queue : { v: 1, items: [...queue.items, id] };

/** Without rows whose picture, quest, document or map is gone */
export const cleared = (queue: StageQueuePayload, exists: (id: string) => boolean): StageQueuePayload => (queue.items.every(exists) ? queue : { v: 1, items: queue.items.filter(exists) });

export const unqueued = (queue: StageQueuePayload, id: string): StageQueuePayload =>
  queue.items.includes(id) ? { v: 1, items: queue.items.filter((item) => item !== id) } : queue;

/**
 * Moves a row one place up or down among those that show. The others keep
 * their place: quests, documents and maps don't show while their module is off or
 * they are still loading.
 */
export function moved(queue: StageQueuePayload, id: string, by: -1 | 1, shows: (id: string) => boolean): StageQueuePayload {
  const visible = queue.items.filter(shows);
  const at = visible.indexOf(id);
  const other = at < 0 ? undefined : visible[at + by];
  if (other === undefined) return queue;
  return { v: 1, items: queue.items.map((item) => (item === id ? other : item === other ? id : item)) };
}

/** The next row after what is shown now; the first when nothing of the queue is shown */
export function nextInQueue(queue: StageQueuePayload, shownId: string | null, exists: (id: string) => boolean): string | null {
  const items = queue.items.filter(exists);
  return items[shownId === null ? 0 : items.indexOf(shownId) + 1] ?? null;
}

