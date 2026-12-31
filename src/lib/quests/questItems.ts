/**
 * Items a quest is about (plan 20261221_plan_next_stage/07, phase 3b): what to
 * bring and what was given along. The quest names the items, never
 * the other way round: whoever carries an item reads its entry, and must not
 * learn from it that a quest exists.
 *
 * - `QuestPayload.items` holds what the readers of the quest may know. A line
 *   without `need` keeps its number to the DM roles.
 * - `QuestSecretPayload.items` holds the lines players don't see, and `needs`
 *   the numbers they don't see. A line is hidden while its objective is, or
 *   while players don't know the item, and opens by itself afterwards; a
 *   hidden objective that is deleted doesn't reveal it.
 * - `splitQuestItems` takes both apart, `mergeQuestItems` puts them together
 *   for DM roles. The quest itself always wins: a line named there is known,
 *   whatever the secret row still says after an interrupted save.
 * - Everything is counted from inventories the reader can open anyway
 *   (`countQuestItems`), so no number says what somebody else carries.
 */
import type { HeldItem, ItemChange } from '../campaign/inventory';
import { contentKey, parseContentRef } from '../srd/content';
import { isInt, isObject, isOneOf, isUuid, hasOnly } from '../validate';
import type { VisibilityOf } from '../world/links';

export const QUEST_ITEM_USES = ['bring', 'given'] as const;
export type QuestItemUse = (typeof QUEST_ITEM_USES)[number];

export const QUEST_ITEM_LIMITS = { items: 20, need: 10_000 } as const;

/** A line as the quest names it */
export interface QuestItem {
  id: string;
  ref: string;
  use: QuestItemUse;
  /** Missing: only DM roles know how many (`QuestSecretPayload.needs`) */
  need?: number;
  /** The objective it belongs to; done objectives are always ticked off by hand */
  objective?: string;
  /** Protected: inventories show the quest, and the app asks before a sale or a throw leaves too few; only for readers of this line */
  keep?: true;
}

export interface QuestItemSecrets {
  /** Lines only DM roles read; a number that players are not to learn later either stands in `needs` */
  items?: QuestItem[];
  needs?: Record<string, number>;
}

/** A line as DM roles edit it */
export interface QuestItemEntry {
  id: string;
  ref: string;
  use: QuestItemUse;
  /** Null when no row says it (readers without the DM key, or a lost row) */
  need: number | null;
  objective: string | null;
  keep: boolean;
  secretNeed: boolean;
}

/** How a new line starts: a DM role protects it by choice, or every bread of the group would carry a sign */
export const newQuestItem = (id: string, ref: string): QuestItemEntry => ({ id, ref, use: 'bring', need: 1, objective: null, keep: false, secretNeed: false });

const ITEM_KEYS = ['id', 'ref', 'use', 'need', 'objective', 'keep'];

function parseItem(value: unknown): QuestItem | null {
  if (!isObject(value) || !hasOnly(value, ITEM_KEYS)) return null;
  const { id, ref, use, need, objective, keep } = value;
  const parsed = parseContentRef(ref);
  if (!isUuid(id) || !parsed || (parsed.source === 'srd' && parsed.kind !== 'item') || !isOneOf(QUEST_ITEM_USES, use)) return null;
  if (need !== undefined && !isInt(need, 1, QUEST_ITEM_LIMITS.need)) return null;
  if (objective !== undefined && !isUuid(objective)) return null;
  if (keep !== undefined && keep !== true) return null;
  return {
    id: id.toLowerCase(),
    ref: String(ref),
    use,
    ...(need !== undefined ? { need } : {}),
    ...(objective !== undefined ? { objective: objective.toLowerCase() } : {}),
    ...(keep ? { keep } : {}),
  };
}

export function parseQuestItems(value: unknown): QuestItem[] | null {
  if (!Array.isArray(value) || value.length > QUEST_ITEM_LIMITS.items) return null;
  const items = value.flatMap((entry) => parseItem(entry) ?? []);
  return items.length === value.length && new Set(items.map(({ id }) => id)).size === items.length ? items : null;
}

export function parseQuestNeeds(value: unknown): Record<string, number> | null {
  if (!isObject(value)) return null;
  const needs: Record<string, number> = {};
  const entries = Object.entries(value);
  if (entries.length > QUEST_ITEM_LIMITS.items) return null;
  for (const [id, need] of entries) {
    if (!isUuid(id) || !isInt(need, 1, QUEST_ITEM_LIMITS.need)) return null;
    needs[id.toLowerCase()] = need;
  }
  return needs;
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

/** All lines a reader has, in the order they were added; without a secret row those the quest names */
export function mergeQuestItems(open: readonly QuestItem[] | undefined, secret: QuestItemSecrets | null | undefined): QuestItemEntry[] {
  const named = new Set((open ?? []).map(({ id }) => id));
  const lines: QuestItem[] = [...(open ?? []), ...(secret?.items ?? []).filter(({ id }) => !named.has(id))];
  return lines.sort(byId).map(({ id, ref, use, need, objective, keep }) => ({
    id,
    ref,
    use,
    need: need ?? secret?.needs?.[id] ?? null,
    objective: objective ?? null,
    keep: keep === true,
    secretNeed: need === undefined,
  }));
}

/** Whether any line names an item of the campaign, so it matters who knows it */
export const namesCampaignItem = (items: readonly Pick<QuestItemEntry, 'ref'>[]): boolean => items.some(({ ref }) => parseContentRef(ref)?.source === 'campaign');

export interface QuestObjectiveIds {
  open: ReadonlySet<string>;
  hidden: ReadonlySet<string>;
}

/** Why players don't see a line; null when they do */
export type HiddenBecause = 'objective' | 'gone' | 'item';

/**
 * `stored`: the lines the quest names on the server. An item nobody can find
 * and a line whose objective was deleted stay as they were, and hidden in a
 * new line: unknown is not the same as open.
 */
export function hiddenBecause(entry: QuestItemEntry, objectives: QuestObjectiveIds, stored: readonly QuestItem[] | undefined, visibilityOf: VisibilityOf): HiddenBecause | null {
  if (entry.objective && objectives.hidden.has(entry.objective)) return 'objective';
  const named = (stored ?? []).some((line) => line.id === entry.id && contentKey(line.ref) === contentKey(entry.ref));
  if (entry.objective && !objectives.open.has(entry.objective) && !named) return 'gone';
  const parsed = parseContentRef(entry.ref);
  if (parsed?.source !== 'campaign') return null;
  const visibility = visibilityOf(parsed.contentId);
  const known = visibility === undefined ? named : visibility === 'party';
  return known ? null : 'item';
}

export interface SplitQuestItems {
  /** Stays in the quest; undefined without any */
  open: QuestItem[] | undefined;
  hidden: QuestItemSecrets;
}

export function splitQuestItems(entries: readonly QuestItemEntry[], objectives: QuestObjectiveIds, stored: readonly QuestItem[] | undefined, visibilityOf: VisibilityOf): SplitQuestItems {
  const open: QuestItem[] = [];
  const items: QuestItem[] = [];
  const needs: Record<string, number> = {};
  for (const entry of [...entries].sort(byId)) {
    const { id, ref, use, need, objective, keep, secretNeed } = entry;
    const why = hiddenBecause(entry, objectives, stored, visibilityOf);
    const linked = objective && (why === 'gone' || objectives.open.has(objective) || objectives.hidden.has(objective));
    const line: QuestItem = { id, ref, use, ...(need !== null && !secretNeed ? { need } : {}), ...(linked ? { objective } : {}), ...(keep ? { keep: true as const } : {}) };
    if (need !== null && secretNeed) needs[id] = need;
    if (why) items.push(line);
    else open.push(line);
  }
  return { open: open.length > 0 ? open : undefined, hidden: { ...(items.length > 0 ? { items } : {}), ...(Object.keys(needs).length > 0 ? { needs } : {}) } };
}

/** Both together, while the quest still names the one or not yet the other; `next` wins */
export function joinItemSecrets(before: QuestItemSecrets, next: QuestItemSecrets): QuestItemSecrets {
  const named = new Set((next.items ?? []).map(({ id }) => id));
  const items = [...(next.items ?? []), ...(before.items ?? []).filter(({ id }) => !named.has(id))].sort(byId);
  const needs = Object.fromEntries(Object.entries({ ...before.needs, ...next.needs }).sort(([a], [b]) => (a < b ? -1 : 1)));
  return { ...(items.length > 0 ? { items } : {}), ...(Object.keys(needs).length > 0 ? { needs } : {}) };
}

/** Whether the quest as it is on the server still says something that belongs in the secret row */
export const saysHidden = (stored: readonly QuestItem[] | undefined, hidden: QuestItemSecrets): boolean =>
  (stored ?? []).some((line) => (hidden.items ?? []).some(({ id }) => id === line.id) || (line.need !== undefined && hidden.needs?.[line.id] !== undefined));

/** The secret part of a row by itself */
export const itemSecretsOf = ({ items, needs }: QuestItemSecrets): QuestItemSecrets => ({ ...(items?.length ? { items } : {}), ...(needs && Object.keys(needs).length > 0 ? { needs } : {}) });

// ---------------------------------------------------------------------------
// Counting
// ---------------------------------------------------------------------------

/** What one character, NPC or storage (`party:<id>`) holds now */
export interface QuestItemHolder {
  holder: string;
  items: readonly HeldItem[];
}

export interface QuestItemCount {
  /** Pieces with everyone who counts */
  total: number;
  /** Who holds how many, those with none left out */
  held: { holder: string; count: number }[];
  /** All there; false while the number is unknown */
  complete: boolean;
}

/** Pieces of the item, whatever the revision and the condition */
export const piecesOf = (items: readonly (HeldItem | ItemChange)[], ref: string): number => {
  const key = contentKey(ref);
  return items.reduce((sum, item) => sum + ('ref' in item && contentKey(item.ref) === key ? item.quantity : 0), 0);
};

/** Text items never count, whatever their name */
export function countQuestItem(item: { ref: string; need?: number | null }, holders: readonly QuestItemHolder[]): QuestItemCount {
  const held = holders.flatMap(({ holder, items }) => {
    const count = piecesOf(items, item.ref);
    return count > 0 ? [{ holder, count }] : [];
  });
  const total = held.reduce((sum, { count }) => sum + count, 0);
  return { total, held, complete: typeof item.need === 'number' && total >= item.need };
}

/** Open objectives whose items to bring are all there: DM roles are asked, nothing is ticked off by itself */
export function readyObjectives(objectives: readonly { id: string; state: string }[], items: readonly QuestItemEntry[], holders: readonly QuestItemHolder[]): string[] {
  return objectives.flatMap(({ id, state }) => {
    const wanted = items.filter((item) => item.use === 'bring' && item.objective === id);
    return state === 'open' && wanted.length > 0 && wanted.every((item) => countQuestItem(item, holders).complete) ? [id] : [];
  });
}

/** A line that is handed over, with what the ledger says about it */
export interface HandOverLine {
  ref: string;
  need: number;
  reason: string;
}

/**
 * What leaves which holder: as many as needed, in the order of the holders,
 * each piece with its condition. Two lines about the same item never take the
 * same piece.
 */
export function handOver(lines: readonly HandOverLine[], holders: readonly QuestItemHolder[]): { holder: string; reason: string; items: ItemChange[] }[] {
  const goes = new Map<string, { holder: string; reason: string; items: ItemChange[] }>();
  const taken = new Map<HeldItem, number>();
  for (const { ref, need, reason } of lines) {
    let left = need;
    const key = contentKey(ref);
    for (const { holder, items } of holders) {
      for (const item of items) {
        if (left === 0 || !('ref' in item) || contentKey(item.ref) !== key) continue;
        const count = Math.min(left, item.quantity - (taken.get(item) ?? 0));
        if (count <= 0) continue;
        const id = `${holder} ${reason}`;
        const part = goes.get(id) ?? { holder, reason, items: [] };
        part.items.push({ ref: item.ref, quantity: -count, ...(item.condition ? { condition: item.condition } : {}) });
        goes.set(id, part);
        taken.set(item, (taken.get(item) ?? 0) + count);
        left -= count;
      }
    }
  }
  return [...goes.values()];
}

/** The chests first, then who took the quest on, then everyone else, each group as it was */
export function contractorsFirst<T extends { holder: string }>(holders: readonly T[], contractors: readonly string[]): T[] {
  const rank = ({ holder }: T) => (holder.startsWith('party:') ? 0 : 2) + (contractors.includes(holder) ? 0 : 1);
  return [...holders].sort((a, b) => rank(a) - rank(b));
}

/** What became of an item that was to be handed over */
export interface HandedOver {
  ref: string;
  given: number;
  missing: number;
}

/** What was announced against what leaves, once per item */
export function handedOver(lines: readonly HandOverLine[], parts: readonly { items: readonly ItemChange[] }[]): HandedOver[] {
  const wanted = new Map<string, HandedOver>();
  for (const { ref, need } of lines) {
    const before = wanted.get(contentKey(ref));
    wanted.set(contentKey(ref), { ref, given: 0, missing: (before?.missing ?? 0) + need });
  }
  return [...wanted.values()].map(({ ref, missing }) => {
    const given = 0 - piecesOf(parts.flatMap(({ items }) => items), ref);
    return { ref, given, missing: missing - given };
  });
}

/** Suggested when a quest ends: only what was to be brought, only when it was done, and only what players know of (`goals`: the objectives they see) */
export const suggestsHandOver = ({ use, objective }: Pick<QuestItemEntry, 'use' | 'objective'>, status: string, goals: readonly { id: string }[]): boolean =>
  use === 'bring' && status === 'completed' && (objective === null || goals.some(({ id }) => id === objective));

// ---------------------------------------------------------------------------
// Protected items
// ---------------------------------------------------------------------------

export interface QuestMark {
  questId: string;
  title: string;
  use: QuestItemUse;
  /** Null: the reader doesn't learn how many */
  need: number | null;
}

/**
 * The protected lines by item (`contentKey`), as readers of these quests know
 * them: every piece of the item counts, wherever it comes from. Takes only
 * what the quests themselves name, never a secret row, so players and DM roles
 * get the same sign, and nobody is asked about a quest they can't read. A
 * sale is never refused for it.
 */
export function questMarks(quests: readonly { id: string; payload: { title: string; status: string; items?: readonly QuestItem[] } }[]): Map<string, QuestMark[]> {
  const marks = new Map<string, QuestMark[]>();
  for (const { id, payload } of quests) {
    if (payload.status !== 'offered' && payload.status !== 'active') continue;
    for (const { ref, use, need, keep } of payload.items ?? []) {
      if (!keep) continue;
      const key = contentKey(ref);
      marks.set(key, [...(marks.get(key) ?? []), { questId: id, title: payload.title, use, need: need ?? null }]);
    }
  }
  return marks;
}

export const marksOf = (marks: ReadonlyMap<string, QuestMark[]>, item: HeldItem | ItemChange): readonly QuestMark[] => ('ref' in item ? (marks.get(contentKey(item.ref)) ?? []) : []);

/** What the sign on an item says: each quest once, and that it needs the item where any of its lines does */
export interface QuestSignMark {
  questId: string;
  title: string;
  needed: boolean;
}

export function signsOf(marks: readonly QuestMark[]): QuestSignMark[] {
  const signs = new Map<string, QuestSignMark>();
  for (const { questId, title, use } of marks) signs.set(questId, { questId, title, needed: use === 'bring' || signs.get(questId)?.needed === true });
  return [...signs.values()].sort((a, b) => Number(b.needed) - Number(a.needed));
}

/**
 * The quest to name when only `left` pieces stay; null while they are enough
 * for all quests together. A number the reader doesn't learn always asks:
 * silence would tell it.
 */
export function shortOf(marks: readonly QuestMark[], left: number): QuestMark | null {
  let needed = 0;
  for (const mark of marks) {
    needed += mark.need ?? 0;
    if (needed > left) return mark;
  }
  return marks.find(({ need }) => need === null) ?? null;
}
