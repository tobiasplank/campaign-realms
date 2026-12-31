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
 * - Phase F3: the paper a quest is written on (charter, notice, wanted
 *   poster, letter, note), an optional picture shown as ink on the paper,
 *   and the board it hangs on (`board.ts`; missing or null:
 *   handed over directly, like a letter).
 * - How a quest ends (plan 20261221_plan_next_stage/02, 6.3): three endings,
 *   each with its own mark on the paper and one optional sentence by a DM.
 *   A passed deadline never ends a quest by itself (`deadlinePassed`).
 */
import { absoluteDay, isValidDate, type CalendarPayload, type GameDate } from '../calendar';
import { isAudienceKey } from '../wiki/doc';
import { parseVeilHints, type VeilHints } from '../textFragments/fragment';
import { STANDARD_CURRENCY, coinKey } from '../campaign/currency';
import { isObject, UUID } from '../validate';
import { parseQuestItems, parseQuestNeeds, type QuestItem, type QuestItemSecrets } from './questItems';
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';

export const QUEST_VERSION = 1;

export const QUEST_STATUSES = ['draft', 'offered', 'active', 'completed', 'failed', 'abandoned'] as const;
export type QuestStatus = (typeof QUEST_STATUSES)[number];

/** Statuses players see as "open" on a quest board */
export const OPEN_QUEST_STATUSES: readonly QuestStatus[] = ['offered', 'active'];

/** How a quest can end: done, not managed in time or at all, or dropped */
export const QUEST_ENDINGS = ['completed', 'failed', 'abandoned'] as const satisfies readonly QuestStatus[];
export type QuestEnding = (typeof QUEST_ENDINGS)[number];
export const questEnding = (status: QuestStatus): QuestEnding | null => QUEST_ENDINGS.find((ending) => ending === status) ?? null;

/** Two endings there were until 2026-12-31 are read as the ones closest to them; the sentence that says what happened stays */
const FORMER_ENDINGS: ReadonlyMap<unknown, QuestEnding> = new Map([['void', 'abandoned'], ['expired', 'failed']]);
const parseStatus = (value: unknown): QuestStatus | null => QUEST_STATUSES.find((status) => status === value) ?? FORMER_ENDINGS.get(value) ?? null;

export const OBJECTIVE_STATES = ['open', 'done', 'failed'] as const;
export type ObjectiveState = (typeof OBJECTIVE_STATES)[number];

/** Party quests are accepted by a party's leader or deputy (or a DM role), single quests by one character */
export const QUEST_KINDS = ['party', 'single'] as const;
export type QuestKind = (typeof QUEST_KINDS)[number];

/** Built-in categories: 'main' can't be removed, 'side' can */
export const MAIN_CATEGORY = 'main';
export const SIDE_CATEGORY = 'side';

/** The paper a quest is written on (chosen when it is created) */
export const QUEST_PAPERS = ['charter', 'notice', 'wanted', 'letter', 'note'] as const;
export type QuestPaper = (typeof QUEST_PAPERS)[number];

/**
 * Picture of a quest: an uploaded file (encrypted like portraits, its key in
 * the quest) or the portrait of an NPC; `ink` draws it as ink on the paper
 * (sepia, multiplied), false keeps the original colors.
 */
export type QuestImage = ({ source: 'upload'; path: string; key: string } | { source: 'npc'; npcId: string }) & { ink: boolean };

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
  categories: 30,
  categoryName: 60,
  veilHint: 160,
  endNote: 300,
} as const;

export interface QuestObjective {
  id: string;
  text: string;
  state: ObjectiveState;
  /** Partial reward, handed out when the objective is done (phase Q2) */
  reward?: QuestReward;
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

/** Who a reward counts for: everyone named gets it in full, or all share it */
export const REWARD_SHARES = ['total', 'each'] as const;
export type RewardShare = (typeof REWARD_SHARES)[number];

export interface QuestReward {
  xp: number;
  /**
   * Coins by coin key `<currencyId>:<coinId>` (any campaign currency).
   * Rewards stored before campaign currencies named standard coin ids
   * ("gp"); the parser reads them as coins of the standard currency.
   */
  coins: Record<string, number>;
  /** 'each': every recipient gets the reward in full; missing: the reward is shared */
  share?: 'each';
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
  /** Party or single quest; missing means party (phase Q2) */
  kind?: QuestKind;
  /** Category id (quest settings); missing means main */
  category?: string;
  /**
   * Who reads the quest once released: everyone or the audience. A quest
   * that isn't released (draft) is stored for DM roles only.
   */
  share?: 'party' | 'selected';
  /** Members outside the audience see a veil with this hint (null: nothing) */
  veil?: { hint: string } | null;
  /** Hints of veiled passages in the text (src/lib/textFragments) */
  veils?: VeilHints;
  /** Advance: paid when the quest is accepted */
  advance?: QuestReward;
  /** Created through the assistant (`aiMark.ts`) */
  ai?: AiMarked['ai'];
  /** Paper; missing: a charter for main quests, a notice otherwise (`questPaperOf`) */
  paper?: QuestPaper;
  image?: QuestImage;
  /** Board id (`board.ts`); missing or null: handed over directly (`questBoardOf`) */
  board?: string | null;
  /**
   * Audience key of the characters at the place of its board, set by the DM
   * browser while the quest is offered on a board shown by place (`places.ts`);
   * the quest is then stored for exactly them.
   */
  place?: string;
  /** Ended quests: one sentence of a DM role on what happened, shown under the mark */
  endNote?: string;
  /** What to bring and what was given along, as far as readers may know (`questItems.ts`) */
  items?: QuestItem[];
}

/** Reward parts already handed out: 'advance', objective ids, 'final' */
export type PaidPart = string;

export interface QuestSecretPayload extends QuestItemSecrets {
  v: 1;
  questId: string;
  notes: string;
  objectives: QuestObjective[];
  paid?: PaidPart[];
  /** Parts somebody is handing out, by the id of that distribution: whoever comes second is asked first */
  paying?: Record<PaidPart, string>;
  /** The deadline whose passing a DM role chose to ignore; a new deadline asks again */
  ignoredDeadline?: GameDate;
  /** Links only DM roles may know of; the quest itself doesn't name them (links.ts) */
  links?: HiddenQuestLinks;
}

export interface HiddenQuestLinks {
  originId?: string;
  /** `at`: place in the whole list */
  involved?: (QuestInvolved & { at: number })[];
}

/** What members outside a quest's audience see (kind 'quest_veil') */
export interface QuestVeilPayload {
  v: 1;
  questId: string;
  category: string;
  kind: QuestKind;
  hint: string;
  /** Only charters say what they are (a sealed roll); every other paper is a sealed letter */
  paper?: 'charter';
}

export interface QuestCategory {
  id: string;
  /** '' for the built-in name of 'main' and 'side' */
  name: string;
}

/** Quest categories of the campaign (kind 'quest_settings') */
export interface QuestSettingsPayload {
  v: 1;
  categories: QuestCategory[];
}

export const DEFAULT_QUEST_SETTINGS: QuestSettingsPayload = { v: 1, categories: [{ id: MAIN_CATEGORY, name: '' }, { id: SIDE_CATEGORY, name: '' }] };

const ITEM_REF = /^(srd|campaign):\S{1,200}$/;
const INVOLVED_REF = /^(world|party):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEGACY_COIN_ID = /^[a-z0-9_-]{1,20}$/;
const COIN_KEY = /^[a-z0-9-]{1,40}:[a-z0-9-]{1,40}$/;
const STAGE_ID = /^[a-z0-9_-]{1,40}$/;
const CATEGORY_ID = /^(main|side|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

type Unknown = Record<string, unknown>;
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
    if (!isObject(item) || !hasOnly(item, ['id', 'text', 'state', 'reward'])) return null;
    const objective = text(item.text, QUEST_LIMITS.objective);
    if (typeof item.id !== 'string' || !UUID.test(item.id) || seen.has(item.id.toLowerCase()) || !objective) return null;
    if (!(OBJECTIVE_STATES as readonly unknown[]).includes(item.state)) return null;
    const reward = item.reward === undefined ? undefined : parseReward(item.reward);
    if (reward === null) return null;
    seen.add(item.id.toLowerCase());
    result.push({ id: item.id.toLowerCase(), text: objective, state: item.state as ObjectiveState, ...(reward && hasReward(reward) ? { reward } : {}) });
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
  if (!isObject(value) || !hasOnly(value, ['xp', 'coins', 'items', 'text', 'share'])) return null;
  if (value.share !== undefined && value.share !== 'each') return null;
  const xp = count(value.xp, QUEST_LIMITS.xp);
  const rewardText = text(value.text, QUEST_LIMITS.rewardText);
  if (xp === null || rewardText === null || !isObject(value.coins) || !Array.isArray(value.items) || value.items.length > QUEST_LIMITS.rewardItems) return null;
  const coins: Record<string, number> = {};
  for (const [id, amount] of Object.entries(value.coins)) {
    const parsed = count(amount, QUEST_LIMITS.coins);
    const key = COIN_KEY.test(id) ? id : LEGACY_COIN_ID.test(id) ? coinKey(STANDARD_CURRENCY, id) : null;
    if (key === null || parsed === null) return null;
    if (parsed > 0) coins[key] = (coins[key] ?? 0) + parsed;
  }
  const items: QuestRewardItem[] = [];
  for (const item of value.items) {
    if (!isObject(item) || !hasOnly(item, ['ref', 'quantity', 'condition'])) return null;
    const quantity = count(item.quantity, QUEST_LIMITS.quantity);
    if (typeof item.ref !== 'string' || !ITEM_REF.test(item.ref) || !quantity) return null;
    if (item.condition !== undefined && (typeof item.condition !== 'string' || !STAGE_ID.test(item.condition))) return null;
    items.push({ ref: item.ref, quantity, ...(item.condition ? { condition: item.condition as string } : {}) });
  }
  return { xp, coins, items, text: rewardText, ...(value.share === 'each' ? { share: 'each' as const } : {}) };
}

function parseDate(value: unknown): GameDate | null | undefined {
  if (value === null) return null;
  if (!isObject(value) || !hasOnly(value, ['year', 'month', 'day'])) return undefined;
  const { year, month, day } = value;
  if (!Number.isInteger(year) || Math.abs(year as number) > 1_000_000 || !Number.isInteger(month) || (month as number) < 0 || (month as number) > 99 || !Number.isInteger(day) || (day as number) < 1 || (day as number) > 999) return undefined;
  return { year: year as number, month: month as number, day: day as number };
}

const QUEST_KEYS = ['v', 'title', 'summary', 'text', 'status', 'origin', 'contractors', 'involved', 'objectives', 'reward', 'deadline', 'audience', 'kind', 'category', 'share', 'veil', 'veils', 'advance', 'ai', 'paper', 'image', 'board', 'place', 'endNote', 'items'];

/** Paths the asset upload hands out: folders and a file name, no dots at the start */
const ASSET_PATH = /^[A-Za-z0-9_-][A-Za-z0-9_./-]{0,255}$/;
const AES_KEY = /^[A-Za-z0-9+/]{43}=$/;

export function parseQuestImage(value: unknown): QuestImage | null {
  if (!isObject(value) || typeof value.ink !== 'boolean') return null;
  if (value.source === 'upload' && hasOnly(value, ['source', 'path', 'key', 'ink'])) {
    if (typeof value.path !== 'string' || !ASSET_PATH.test(value.path) || value.path.includes('..') || typeof value.key !== 'string' || !AES_KEY.test(value.key)) return null;
    return { source: 'upload', path: value.path, key: value.key, ink: value.ink };
  }
  if (value.source === 'npc' && hasOnly(value, ['source', 'npcId', 'ink'])) {
    if (typeof value.npcId !== 'string' || !UUID.test(value.npcId)) return null;
    return { source: 'npc', npcId: value.npcId.toLowerCase(), ink: value.ink };
  }
  return null;
}

export function parseQuest(value: unknown): QuestPayload | null {
  if (!isObject(value) || value.v !== QUEST_VERSION || !hasOnly(value, QUEST_KEYS)) return null;
  const title = text(value.title, QUEST_LIMITS.title);
  const summary = text(value.summary, QUEST_LIMITS.summary);
  const body = text(value.text, QUEST_LIMITS.text);
  if (!title || summary === null || body === null) return null;
  const status = parseStatus(value.status);
  if (!status) return null;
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
  if (value.kind !== undefined && !(QUEST_KINDS as readonly unknown[]).includes(value.kind)) return null;
  if (value.category !== undefined && (typeof value.category !== 'string' || !CATEGORY_ID.test(value.category))) return null;
  if (value.share !== undefined && value.share !== 'party' && value.share !== 'selected') return null;
  let veil: QuestPayload['veil'];
  if (value.veil !== undefined && value.veil !== null) {
    if (!isObject(value.veil) || !hasOnly(value.veil, ['hint'])) return null;
    const hint = text(value.veil.hint, QUEST_LIMITS.veilHint);
    if (hint === null) return null;
    veil = { hint };
  }
  const veils = value.veils === undefined ? undefined : parseVeilHints(value.veils);
  if (value.veils !== undefined && !veils) return null;
  const advance = value.advance === undefined ? undefined : parseReward(value.advance);
  const mark = readAiMark(value.ai);
  if (advance === null || !mark) return null;
  if (value.paper !== undefined && !(QUEST_PAPERS as readonly unknown[]).includes(value.paper)) return null;
  const image = value.image === undefined ? undefined : parseQuestImage(value.image);
  if (image === null) return null;
  if (value.board !== undefined && value.board !== null && (typeof value.board !== 'string' || !UUID.test(value.board))) return null;
  if (value.place !== undefined && !isAudienceKey(value.place)) return null;
  const endNote = value.endNote === undefined ? '' : text(value.endNote, QUEST_LIMITS.endNote);
  if (endNote === null) return null;
  const items = value.items === undefined ? [] : parseQuestItems(value.items);
  if (!items) return null;
  return {
    v: QUEST_VERSION,
    title,
    summary,
    text: body,
    status,
    origin: { worldId: worldId === null ? null : (worldId as string).toLowerCase(), text: originText },
    contractors: { parties, characters },
    involved,
    objectives,
    reward,
    deadline,
    ...(value.audience !== undefined ? { audience: value.audience as string } : {}),
    ...(value.kind !== undefined ? { kind: value.kind as QuestKind } : {}),
    ...(value.category !== undefined ? { category: value.category as string } : {}),
    ...(value.share !== undefined ? { share: value.share as 'party' | 'selected' } : {}),
    ...(veil ? { veil } : {}),
    ...(veils && Object.keys(veils).length > 0 ? { veils } : {}),
    ...(advance && hasReward(advance) ? { advance } : {}),
    ...mark,
    ...(value.paper !== undefined ? { paper: value.paper as QuestPaper } : {}),
    ...(image ? { image } : {}),
    ...(value.board !== undefined ? { board: value.board === null ? null : (value.board as string).toLowerCase() } : {}),
    ...(value.place !== undefined ? { place: value.place as string } : {}),
    ...(endNote ? { endNote } : {}),
    ...(items.length > 0 ? { items } : {}),
  };
}

function parseHiddenLinks(value: unknown): HiddenQuestLinks | null {
  if (!isObject(value) || !hasOnly(value, ['originId', 'involved'])) return null;
  if (value.originId !== undefined && (typeof value.originId !== 'string' || !UUID.test(value.originId))) return null;
  const links: HiddenQuestLinks = value.originId === undefined ? {} : { originId: value.originId.toLowerCase() };
  if (value.involved === undefined) return links;
  if (!Array.isArray(value.involved)) return null;
  const places: number[] = [];
  const entries: unknown[] = [];
  for (const item of value.involved as unknown[]) {
    if (!isObject(item) || !Number.isInteger(item.at) || (item.at as number) < 0 || (item.at as number) >= QUEST_LIMITS.involved) return null;
    const { at, ...entry } = item;
    places.push(at as number);
    entries.push(entry);
  }
  const involved = parseInvolved(entries);
  return involved && { ...links, ...(involved.length > 0 ? { involved: involved.map((entry, index) => ({ at: places[index], ...entry })) } : {}) };
}

const isPaidPart = (part: unknown): part is PaidPart => part === 'advance' || part === 'final' || (typeof part === 'string' && UUID.test(part));

export function parseQuestSecret(value: unknown): QuestSecretPayload | null {
  if (!isObject(value) || value.v !== QUEST_VERSION || !hasOnly(value, ['v', 'questId', 'notes', 'objectives', 'paid', 'paying', 'ignoredDeadline', 'links', 'items', 'needs'])) return null;
  const notes = text(value.notes, QUEST_LIMITS.notes);
  const objectives = parseObjectives(value.objectives);
  if (typeof value.questId !== 'string' || !UUID.test(value.questId) || notes === null || !objectives) return null;
  let paid: string[] | undefined;
  if (value.paid !== undefined) {
    if (!Array.isArray(value.paid) || value.paid.length > QUEST_LIMITS.objectives + 2) return null;
    if (!value.paid.every(isPaidPart)) return null;
    paid = [...new Set(value.paid.map((part: string) => part.toLowerCase()))];
  }
  const paying: Record<PaidPart, string> = {};
  if (value.paying !== undefined) {
    if (!isObject(value.paying)) return null;
    const entries = Object.entries(value.paying);
    if (entries.length > QUEST_LIMITS.objectives + 2) return null;
    for (const [part, by] of entries) {
      if (!isPaidPart(part) || typeof by !== 'string' || !UUID.test(by)) return null;
      paying[part.toLowerCase()] = by.toLowerCase();
    }
  }
  const ignored = value.ignoredDeadline === undefined ? undefined : parseDate(value.ignoredDeadline);
  if (value.ignoredDeadline !== undefined && !ignored) return null;
  const links = value.links === undefined ? {} : parseHiddenLinks(value.links);
  const items = value.items === undefined ? [] : parseQuestItems(value.items);
  const needs = value.needs === undefined ? {} : parseQuestNeeds(value.needs);
  if (!links || !items || !needs) return null;
  return { v: QUEST_VERSION, questId: value.questId.toLowerCase(), notes, objectives, ...(paid && paid.length > 0 ? { paid } : {}), ...(Object.keys(paying).length > 0 ? { paying } : {}), ...(ignored ? { ignoredDeadline: ignored } : {}), ...(Object.keys(links).length > 0 ? { links } : {}), ...(items.length > 0 ? { items } : {}), ...(Object.keys(needs).length > 0 ? { needs } : {}) };
}

export function parseQuestVeil(value: unknown): QuestVeilPayload | null {
  if (!isObject(value) || value.v !== QUEST_VERSION || !hasOnly(value, ['v', 'questId', 'category', 'kind', 'hint', 'paper'])) return null;
  const hint = text(value.hint, QUEST_LIMITS.veilHint);
  if (typeof value.questId !== 'string' || !UUID.test(value.questId) || typeof value.category !== 'string' || !CATEGORY_ID.test(value.category) || hint === null) return null;
  if (!(QUEST_KINDS as readonly unknown[]).includes(value.kind)) return null;
  if (value.paper !== undefined && value.paper !== 'charter') return null;
  return { v: QUEST_VERSION, questId: value.questId.toLowerCase(), category: value.category, kind: value.kind as QuestKind, hint, ...(value.paper === 'charter' ? { paper: 'charter' as const } : {}) };
}

export function parseQuestSettings(value: unknown): QuestSettingsPayload | null {
  if (!isObject(value) || value.v !== QUEST_VERSION || !hasOnly(value, ['v', 'categories'])) return null;
  if (!Array.isArray(value.categories) || value.categories.length > QUEST_LIMITS.categories) return null;
  const categories: QuestCategory[] = [];
  const seen = new Set<string>();
  for (const item of value.categories) {
    if (!isObject(item) || !hasOnly(item, ['id', 'name']) || typeof item.id !== 'string' || !CATEGORY_ID.test(item.id) || seen.has(item.id)) return null;
    const name = text(item.name, QUEST_LIMITS.categoryName);
    if (name === null || (!name && item.id !== MAIN_CATEGORY && item.id !== SIDE_CATEGORY)) return null;
    seen.add(item.id);
    categories.push({ id: item.id, name });
  }
  // The main category always exists and comes first
  if (categories[0]?.id !== MAIN_CATEGORY) return null;
  return { v: QUEST_VERSION, categories };
}

/** The paper of a quest: the chosen one, else a charter for main quests and a notice for the others */
export const questPaperOf = (quest: Pick<QuestPayload, 'paper' | 'category'>): QuestPaper => quest.paper ?? ((quest.category ?? MAIN_CATEGORY) === MAIN_CATEGORY ? 'charter' : 'notice');

export const questKindOf = (quest: Pick<QuestPayload, 'kind'>): QuestKind => quest.kind ?? 'party';
export const questCategoryOf = (quest: Pick<QuestPayload, 'category'>, settings: QuestSettingsPayload): string =>
  quest.category && settings.categories.some((category) => category.id === quest.category) ? quest.category : MAIN_CATEGORY;

/**
 * Whether the quest is released: not a draft and stored for its readers. An
 * audience without anyone in it (only its veil is shared), or a place board
 * nobody is at, is stored for DM roles but counts as released; older quests
 * stored that way don't.
 */
export const isReleased = (quest: Pick<QuestPayload, 'status' | 'share' | 'place'>, visibility: string): boolean =>
  quest.status !== 'draft' && (visibility !== 'gm' || quest.share === 'selected' || quest.place !== undefined);

/** How a quest stands for its readers: once accepted it is under way, also before a DM role's browser has written that down */
export const shownStatus = (status: QuestStatus, accepted: boolean): QuestStatus => (status === 'offered' && accepted ? 'active' : status);

/** Reward parts that are earned but not handed out yet */
export function duePayments(quest: QuestPayload, secret: Pick<QuestSecretPayload, 'paid'> | null, accepted: boolean): { part: PaidPart; reward: QuestReward; objective?: QuestObjective }[] {
  const paid = new Set(secret?.paid ?? []);
  const due: { part: PaidPart; reward: QuestReward; objective?: QuestObjective }[] = [];
  if (quest.advance && accepted && !paid.has('advance')) due.push({ part: 'advance', reward: quest.advance });
  for (const objective of quest.objectives) if (objective.reward && objective.state === 'done' && !paid.has(objective.id)) due.push({ part: objective.id, reward: objective.reward, objective });
  return due;
}

/**
 * Sum of reward parts (for the distribution wizard). When every part is
 * per person, the sum is per person too; when parts are mixed, per-person
 * parts count once for each of the `people` recipients and the sum is shared.
 */
export function sumRewards(rewards: readonly QuestReward[], people = 1): QuestReward {
  const each = rewards.length > 0 && rewards.every((reward) => reward.share === 'each');
  const total = emptyReward();
  if (each) total.share = 'each';
  for (const reward of rewards) {
    const times = !each && reward.share === 'each' ? Math.max(1, people) : 1;
    total.xp += reward.xp * times;
    for (const [coin, amount] of Object.entries(reward.coins)) total.coins[coin] = (total.coins[coin] ?? 0) + amount * times;
    for (const item of reward.items) {
      const same = total.items.find((entry) => entry.ref === item.ref && entry.condition === item.condition);
      if (same) same.quantity += item.quantity * times;
      else total.items.push({ ...item, quantity: item.quantity * times });
    }
  }
  return total;
}

export const emptyReward = (): QuestReward => ({ xp: 0, coins: {}, items: [], text: '' });

export const hasReward = (reward: QuestReward): boolean => reward.xp > 0 || Object.keys(reward.coins).length > 0 || reward.items.length > 0;

/** Log event of a status change, null when nothing is logged (drafts, unchanged) */
export function questLogStatus(before: QuestStatus | null, after: QuestStatus): 'offered' | 'accepted' | QuestEnding | null {
  if (before === after || after === 'draft') return null;
  return after === 'active' ? 'accepted' : after;
}

/** In-game days left until the deadline (negative when past); null without deadline or calendar */
export function daysLeft(calendar: Pick<CalendarPayload, 'months'> | null, today: GameDate | null, deadline: GameDate | null): number | null {
  if (!calendar || !today || !deadline || !isValidDate(calendar, deadline)) return null;
  return absoluteDay(calendar, deadline) - absoluteDay(calendar, today);
}

const sameDate = (a: GameDate | null | undefined, b: GameDate | null | undefined): boolean => Boolean(a && b && a.year === b.year && a.month === b.month && a.day === b.day);

/**
 * Whether DM roles are asked what a passed deadline means: the quest is still
 * open, the calendar is past its deadline and nobody chose to ignore exactly
 * this deadline. Nothing expires by itself.
 */
export function deadlinePassed(quest: Pick<QuestPayload, 'status' | 'deadline'>, secret: Pick<QuestSecretPayload, 'ignoredDeadline'> | null, calendar: Pick<CalendarPayload, 'months' | 'current'> | null): boolean {
  if (!OPEN_QUEST_STATUSES.includes(quest.status)) return false;
  const left = daysLeft(calendar, calendar?.current ?? null, quest.deadline);
  return left !== null && left < 0 && !sameDate(secret?.ignoredDeadline, quest.deadline);
}

/** The status a reopened quest gets: running when someone accepted it, on offer otherwise */
export const reopenedStatus = (accepted: boolean): QuestStatus => (accepted ? 'active' : 'offered');

/** What members outside the audience of a quest get to read: the hint, never its title */
export const questVeil = (questId: string, quest: Pick<QuestPayload, 'category' | 'kind' | 'paper'>, veil: NonNullable<QuestPayload['veil']>): QuestVeilPayload => ({
  v: QUEST_VERSION,
  questId,
  category: quest.category ?? MAIN_CATEGORY,
  kind: questKindOf(quest),
  hint: veil.hint,
  ...(questPaperOf(quest) === 'charter' ? { paper: 'charter' as const } : {}),
});

/**
 * Whether a save puts the veil up or leaves it there. An ended quest keeps
 * the veil it has; one whose veil was taken down when it ended (void and
 * expired quests lost theirs) doesn't get it back by itself.
 */
export const showsVeil = (status: QuestStatus, before: { status: QuestStatus; veil: boolean; row: boolean } | null): boolean =>
  !(questEnding(status) && before && questEnding(before.status) && before.veil && !before.row);

/** "Main quest", not "Main quests": categories are named as lists are, one quest by itself says it in the singular; names a campaign chose stay */
export function categoryOfOne(name: string, texts: { categories: { main: string; side: string }; page: { categories: { main: string; side: string } } }): string {
  if (name === texts.categories.main) return texts.page.categories.main;
  return name === texts.categories.side ? texts.page.categories.side : name;
}
