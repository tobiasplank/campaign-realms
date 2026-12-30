/**
 * What lies on the table (plan 20261221_plan_next_stage/07b, step 1): one row
 * per campaign that every member reads, so it never holds anything not
 * everyone may see. And the queue, one row only DM roles read. Pure functions;
 * store.ts saves what they return.
 */
import { hasOnly, isUuid } from '../validate';
import { parseStagePiece, type StagePiece } from './piece';

export const STAGE_LIMITS = { today: 40, queue: 100 } as const;

/** Without a play session "today" ends after this time */
const TODAY_MS = 12 * 60 * 60 * 1000;

/** Content kind `stage`, visibility `party` */
export interface StagePayload {
  v: 1;
  shown: StagePiece | null;
  /** Play session `today` belongs to; null outside of sessions */
  session: string | null;
  /** What was shown, the newest first */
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
  const shown = value.shown === null ? null : parseStagePiece(value.shown);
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
 */
export function show(stage: StagePayload, piece: StagePiece, running: string | null, now: Date, once = false): StagePayload {
  const before = shownToday(stage, running, now).filter(({ id }) => id !== piece.id);
  return { v: 1, shown: piece, session: running, today: once ? before : [piece, ...before].slice(0, STAGE_LIMITS.today) };
}

/** Clears the table; what was shown today stays readable */
export const clearTable = (stage: StagePayload): StagePayload => ({ ...stage, shown: null });

/** New words for a piece that lies on the table or was shown today */
export function reworded(stage: StagePayload, id: string, line: string | undefined): StagePayload {
  if (![stage.shown, ...stage.today].some((piece) => piece?.id === id && piece.line !== line)) return stage;
  const change = ({ line: _before, ...piece }: StagePiece): StagePiece => (line === undefined ? piece : { ...piece, line });
  const { shown, today } = stage;
  return { ...stage, shown: shown?.id === id ? change(shown) : shown, today: today.map((piece) => (piece.id === id ? change(piece) : piece)) };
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

export const unqueued = (queue: StageQueuePayload, id: string): StageQueuePayload =>
  queue.items.includes(id) ? { v: 1, items: queue.items.filter((item) => item !== id) } : queue;

/** Moves a row one place up or down among those that still exist */
export function moved(queue: StageQueuePayload, id: string, by: -1 | 1, exists: (id: string) => boolean): StageQueuePayload {
  const items = queue.items.filter(exists);
  const from = items.indexOf(id);
  const to = from + by;
  if (from < 0 || to < 0 || to >= items.length) return queue;
  [items[from], items[to]] = [items[to], items[from]];
  return { v: 1, items };
}

/** The next row after what is shown now; the first when nothing of the queue is shown */
export function nextInQueue(queue: StageQueuePayload, shownId: string | null, exists: (id: string) => boolean): string | null {
  const items = queue.items.filter(exists);
  return items[shownId === null ? 0 : items.indexOf(shownId) + 1] ?? null;
}

/** Whether two states show the same, so a reload draws nothing anew */
export const sameShown = (a: StagePiece | null, b: StagePiece | null): boolean => a?.id === b?.id && a?.at === b?.at && a?.line === b?.line;
