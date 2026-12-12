/**
 * Quests (phase Q, plan 20261212_plan_alpha_launch section 14): payloads of
 * campaign content of kind 'quest' and 'quest_secret' and their strict
 * parsers.
 *
 * - The quest row holds what its readers may know: title, text, status,
 *   origin, contractors, other parties involved, visible objectives, reward
 *   and deadline. Its visibility is 'party', 'gm' or 'selected' with an
 *   audience of parties and characters (like wiki entries).
 * - The secret row (always 'gm') holds the DM notes and hidden objectives.
 *   Revealing an objective moves it into the quest row.
 * - DM roles set the status; players read it.
 */
import { absoluteDay, isValidDate, type CalendarPayload, type GameDate } from '../calendar';
import { isAudienceKey } from '../wiki/doc';

export const QUEST_VERSION = 1;

export const QUEST_STATUSES = ['draft', 'offered', 'active', 'completed', 'failed', 'abandoned'] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

/** Statuses players see as "open" on a quest board */
export const OPEN_QUEST_STATUSES: readonly QuestStatus[] = ['offered', 'active'];

export const OBJECTIVE_STATES = ['open', 'done', 'failed'] as const;
export type ObjectiveState = (typeof OBJECTIVE_STATES)[number];

export const INVOLVED_ROLES = ['support', 'rival'] as const;
export type InvolvedRole = (typeof INVOLVED_ROLES)[number];

export const QUEST_LIMITS = {
  title: 200,
  summary: 500,
  text: 20000,
  originText: 200,
  objectives: 50,
  objective: 300,
  involved: 30,
  name: 120,
  rewardText: 1000,
  rewardItems: 50,
  notes: 20000,
  xp: 1_000_000,
  coins: 100_000_000,
  quantity: 10_000,
} as const;

export interface QuestObjective {
  id: string;
  text: string;
  state: ObjectiveState;
}

/** Someone else involved: a node of the world register, a party, or a free name */
export interface QuestInvolved {
  /** `world:<id>` or `party:<id>`, null for a free name */
  ref: string | null;
  name: string;
  role: InvolvedRole;
}

export interface QuestRewardItem {
  ref: string;
  quantity: number;
  /** Item condition stage id (phase L), optional */
  condition?: string;
}

export interface QuestReward {
  xp: number;
  /** Coins of the standard currency by coin id */
  coins: Record<string, number>;
  items: QuestRewardItem[];
  /** Anything else (favours, titles, land) */
  text: string;
}

export interface QuestPayload {
  v: 1;
  title: string;
  summary: string;
  text: string;
  status: QuestStatus;
  /** Who gave the quest: a world node (city, organization, person) or free text */
  origin: { worldId: string | null; text: string };
  contractors: { parties: string[]; characters: string[] };
  involved: QuestInvolved[];
  objectives: QuestObjective[];
  reward: QuestReward;
  deadline: GameDate | null;
  /** Readers when the row is 'selected' (wiki audience key) */
  audience?: string;
}

export interface QuestSecretPayload {
  v: 1;
  questId: string;
  notes: string;
  objectives: QuestObjective[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ITEM_REF = /^(srd|campaign):\S{1,200}$/;
const INVOLVED_REF = /^(world|party):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COIN_ID = /^[a-z0-9_-]{1,20}$/;
const STAGE_ID = /^[a-z0-9_-]{1,40}$/;

type Unknown = Record<string, unknown>;
const isObject = (value: unknown): value is Unknown => typeof value === 'object' && value !== null && !Array.isArray(value);
const hasOnly = (record: Unknown, keys: readonly string[]) => Object.keys(record).every((key) => keys.includes(key));
const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim().length <= max ? value.trim() : null);
const count = (value: unknown, max: number): number | null => (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= max ? (value as number) : null);

function ids(value: unknown, max = 100): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  if (!value.every((id) => typeof id === 'string' && UUID.test(id))) return null;
  return [...new Set(value.map((id: string) => id.toLowerCase()))];
}

export function parseObjectives(value: unknown): QuestObjective[] | null {
  if (!Array.isArray(value) || value.length > QUEST_LIMITS.objectives) return null;
  const result: QuestObjective[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['id', 'text', 'state'])) return null;
    const objective = text(item.text, QUEST_LIMITS.objective);
    if (typeof item.id !== 'string' || !UUID.test(item.id) || seen.has(item.id.toLowerCase()) || !objective) return null;
    if (!(OBJECTIVE_STATES as readonly unknown[]).includes(item.state)) return null;
    seen.add(item.id.toLowerCase());
    result.push({ id: item.id.toLowerCase(), text: objective, state: item.state as ObjectiveState });
  }
  return result;
}

function parseInvolved(value: unknown): QuestInvolved[] | null {
  if (!Array.isArray(value) || value.length > QUEST_LIMITS.involved) return null;
  const result: QuestInvolved[] = [];
  for (const item of value) {
    if (!isObject(item) || !hasOnly(item, ['ref', 'name', 'role'])) return null;
    const name = text(item.name, QUEST_LIMITS.name);
    if (name === null || !(INVOLVED_ROLES as readonly unknown[]).includes(item.role)) return null;
    if (item.ref !== null && (typeof item.ref !== 'string' || !INVOLVED_REF.test(item.ref))) return null;
    if (item.ref === null && !name) return null;
    result.push({ ref: item.ref === null ? null : (item.ref as string).toLowerCase(), name, role: item.role as InvolvedRole });
  }
  return result;
}

export function parseReward(value: unknown): QuestReward | null {
  if (!isObject(value) || !hasOnly(value, ['xp', 'coins', 'items', 'text'])) return null;
  const xp = count(value.xp, QUEST_LIMITS.xp);
  const rewardText = text(value.text, QUEST_LIMITS.rewardText);
  if (xp === null || rewardText === null || !isObject(value.coins) || !Array.isArray(value.items) || value.items.length > QUEST_LIMITS.rewardItems) return null;
  const coins: Record<string, number> = {};
  for (const [id, amount] of Object.entries(value.coins)) {
    const parsed = count(amount, QUEST_LIMITS.coins);
    if (!COIN_ID.test(id) || parsed === null) return null;
    if (parsed > 0) coins[id] = parsed;
  }
  const items: QuestRewardItem[] = [];
  for (const item of value.items) {
    if (!isObject(item) || !hasOnly(item, ['ref', 'quantity', 'condition'])) return null;
    const quantity = count(item.quantity, QUEST_LIMITS.quantity);
    if (typeof item.ref !== 'string' || !ITEM_REF.test(item.ref) || !quantity) return null;
    if (item.condition !== undefined && (typeof item.condition !== 'string' || !STAGE_ID.test(item.condition))) return null;
    items.push({ ref: item.ref, quantity, ...(item.condition ? { condition: item.condition as string } : {}) });
  }
  return { xp, coins, items, text: rewardText };
}

function parseDate(value: unknown): GameDate | null | undefined {
  if (value === null) return null;
  if (!isObject(value) || !hasOnly(value, ['year', 'month', 'day'])) return undefined;
  const { year, month, day } = value;
  if (!Number.isInteger(year) || Math.abs(year as number) > 1_000_000 || !Number.isInteger(month) || (month as number) < 0 || (month as number) > 99 || !Number.isInteger(day) || (day as number) < 1 || (day as number) > 999) return undefined;
  return { year: year as number, month: month as number, day: day as number };
}

const QUEST_KEYS = ['v', 'title', 'summary', 'text', 'status', 'origin', 'contractors', 'involved', 'objectives', 'reward', 'deadline', 'audience'];

export function parseQuest(value: unknown): QuestPayload | null {
  if (!isObject(value) || value.v !== QUEST_VERSION || !hasOnly(value, QUEST_KEYS)) return null;
  const title = text(value.title, QUEST_LIMITS.title);
  const summary = text(value.summary, QUEST_LIMITS.summary);
  const body = text(value.text, QUEST_LIMITS.text);
  if (!title || summary === null || body === null) return null;
  if (!(QUEST_STATUSES as readonly unknown[]).includes(value.status)) return null;
  if (!isObject(value.origin) || !hasOnly(value.origin, ['worldId', 'text'])) return null;
  const originText = text(value.origin.text, QUEST_LIMITS.originText);
  const worldId = value.origin.worldId;
  if (originText === null || (worldId !== null && (typeof worldId !== 'string' || !UUID.test(worldId)))) return null;
  if (!isObject(value.contractors) || !hasOnly(value.contractors, ['parties', 'characters'])) return null;
  const parties = ids(value.contractors.parties);
  const characters = ids(value.contractors.characters);
  const involved = parseInvolved(value.involved);
  const objectives = parseObjectives(value.objectives);
  const reward = parseReward(value.reward);
  const deadline = parseDate(value.deadline);
  if (!parties || !characters || !involved || !objectives || !reward || deadline === undefined) return null;
  if (value.audience !== undefined && !isAudienceKey(value.audience)) return null;
  return {
    v: QUEST_VERSION,
    title,
    summary,
    text: body,
    status: value.status as QuestStatus,
    origin: { worldId: worldId === null ? null : (worldId as string).toLowerCase(), text: originText },
    contractors: { parties, characters },
    involved,
    objectives,
    reward,
    deadline,
    ...(value.audience !== undefined ? { audience: value.audience as string } : {}),
  };
}

export function parseQuestSecret(value: unknown): QuestSecretPayload | null {
  if (!isObject(value) || value.v !== QUEST_VERSION || !hasOnly(value, ['v', 'questId', 'notes', 'objectives'])) return null;
  const notes = text(value.notes, QUEST_LIMITS.notes);
  const objectives = parseObjectives(value.objectives);
  if (typeof value.questId !== 'string' || !UUID.test(value.questId) || notes === null || !objectives) return null;
  return { v: QUEST_VERSION, questId: value.questId.toLowerCase(), notes, objectives };
}

export const emptyReward = (): QuestReward => ({ xp: 0, coins: {}, items: [], text: '' });

export const hasReward = (reward: QuestReward): boolean => reward.xp > 0 || Object.keys(reward.coins).length > 0 || reward.items.length > 0;

/** Log event of a status change, null when nothing is logged (drafts, unchanged) */
export function questLogStatus(before: QuestStatus | null, after: QuestStatus): 'offered' | 'accepted' | 'completed' | 'failed' | 'abandoned' | null {
  if (before === after || after === 'draft') return null;
  return after === 'active' ? 'accepted' : after;
}

/** In-game days left until the deadline (negative when past); null without deadline or calendar */
export function daysLeft(calendar: Pick<CalendarPayload, 'months'> | null, today: GameDate | null, deadline: GameDate | null): number | null {
  if (!calendar || !today || !deadline || !isValidDate(calendar, deadline)) return null;
  return absoluteDay(calendar, deadline) - absoluteDay(calendar, today);
}
