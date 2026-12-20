/**
 * Quest boards and whereabouts (plan 20261219_plan_ui_feedback_round, F3):
 * payloads of campaign content of kind 'quest_board' and 'whereabouts',
 * their strict parsers and who sees a board or shop "by place".
 *
 * - A board has a name, a place (world node, or none) and a `show` rule:
 *   'place' (default) for the characters at that place or at a place inside
 *   it, 'always' for everyone, 'hidden' for DM roles only. Shops take the
 *   same rule (`ShopPayload.show`).
 * - Whereabouts (one row, visibility 'party', DM roles write) give each
 *   party a place; a character without a party, or one that split off from
 *   its party, has a place of its own.
 * - "By place" is real protection, not a filter: the DM browser turns the
 *   characters present into an audience key (`placeAudience`) and stores the
 *   row for exactly them, like a wiki entry with an audience.
 * - There is no general board of its own (P8 follow-up): a DM who wants
 *   one creates it. Quests without a board, older ones included, are handed
 *   over directly (`questBoardOf`).
 */
import { isObject, UUID } from '../validate';
import { isAudienceKey, MAX_AUDIENCE_TOKENS } from '../wiki/doc';

export const BOARD_VERSION = 1;

export const SHOW_RULES = ['place', 'always', 'hidden'] as const;
export type ShowRule = (typeof SHOW_RULES)[number];

export const BOARD_LIMITS = { name: 120, places: 500 } as const;

/**
 * Where a quest shows: the id of a board the reader sees, null when it is
 * handed over directly (no board stored, older quests included), undefined
 * when it hangs on a board the reader can't see (it stays off the overview).
 */
export function questBoardOf(board: string | null | undefined, visibleBoards: ReadonlySet<string>): string | null | undefined {
  if (board === null || board === undefined) return null;
  return visibleBoards.has(board) ? board : undefined;
}

export interface QuestBoardPayload {
  v: 1;
  name: string;
  /** Place of the board (world node); null for a board without a place */
  worldId: string | null;
  show: ShowRule;
  /** Audience key of the characters at its place, when shown by place */
  audience?: string;
}

export interface WhereaboutsPayload {
  v: 1;
  /** Place of each party (world node id) */
  parties: Record<string, string>;
  /** Characters with a place of their own: without a party, or split off from it */
  characters: Record<string, string>;
}

export const EMPTY_WHEREABOUTS: WhereaboutsPayload = { v: 1, parties: {}, characters: {} };

type Unknown = Record<string, unknown>;
const hasOnly = (record: Unknown, keys: readonly string[]) => Object.keys(record).every((key) => keys.includes(key));
const isShowRule = (value: unknown): value is ShowRule => (SHOW_RULES as readonly unknown[]).includes(value);

export function parseShowRule(value: unknown): ShowRule | null {
  return isShowRule(value) ? value : null;
}

export function parseQuestBoard(value: unknown): QuestBoardPayload | null {
  if (!isObject(value) || value.v !== BOARD_VERSION || !hasOnly(value, ['v', 'name', 'worldId', 'show', 'audience'])) return null;
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > BOARD_LIMITS.name) return null;
  if (value.worldId !== null && (typeof value.worldId !== 'string' || !UUID.test(value.worldId))) return null;
  if (!isShowRule(value.show)) return null;
  if (value.audience !== undefined && !isAudienceKey(value.audience)) return null;
  return {
    v: BOARD_VERSION,
    name,
    worldId: value.worldId === null ? null : (value.worldId as string).toLowerCase(),
    show: value.show,
    ...(value.audience !== undefined ? { audience: value.audience as string } : {}),
  };
}

function placeMap(value: unknown): Record<string, string> | null {
  if (!isObject(value)) return null;
  const entries = Object.entries(value);
  if (entries.length > BOARD_LIMITS.places) return null;
  const result: Record<string, string> = {};
  for (const [id, place] of entries) {
    if (!UUID.test(id) || typeof place !== 'string' || !UUID.test(place)) return null;
    result[id.toLowerCase()] = place.toLowerCase();
  }
  return result;
}

export function parseWhereabouts(value: unknown): WhereaboutsPayload | null {
  if (!isObject(value) || value.v !== BOARD_VERSION || !hasOnly(value, ['v', 'parties', 'characters'])) return null;
  const parties = placeMap(value.parties);
  const characters = placeMap(value.characters);
  if (!parties || !characters) return null;
  return { v: BOARD_VERSION, parties, characters };
}

/** Active party memberships (from the unlock recipients) */
export type Memberships = readonly { partyId: string; characterId: string; status: string }[];

/**
 * Where a character is: its own place, else the place of its (first active)
 * party, else nowhere.
 */
export function placeOfCharacter(characterId: string, whereabouts: WhereaboutsPayload, memberships: Memberships): string | null {
  const own = whereabouts.characters[characterId];
  if (own) return own;
  for (const row of memberships) {
    if (row.status !== 'active' || row.characterId !== characterId) continue;
    const place = whereabouts.parties[row.partyId];
    if (place) return place;
  }
  return null;
}

/**
 * The audience key of the characters at a place or at a place inside it
 * (`inside`: the node ids below it); 'gm' when nobody is there. Characters
 * are listed one by one, so a member who split off from a party present
 * isn't let in. Capped at the audience limit (a campaign has far fewer
 * characters).
 */
export function placeAudience(worldId: string, inside: ReadonlySet<string>, characterIds: readonly string[], whereabouts: WhereaboutsPayload, memberships: Memberships): string {
  const present = characterIds.filter((id) => {
    const place = placeOfCharacter(id, whereabouts, memberships);
    return place !== null && (place === worldId || inside.has(place));
  });
  const tokens = [...new Set(present.map((id) => `c:${id.toLowerCase()}`))].sort().slice(0, MAX_AUDIENCE_TOKENS);
  return tokens.length > 0 ? tokens.join(' ') : 'gm';
}

/**
 * How a board or shop is stored for its show rule: everyone, DM roles, or
 * the audience of the characters at its place. A place rule without a place
 * reads as "always".
 */
export function showStorage(show: ShowRule, worldId: string | null, placeKey: (worldId: string) => string): { visibility: 'party' } | { visibility: 'gm' } | { visibility: 'selected'; audience: string } {
  if (show === 'hidden') return { visibility: 'gm' };
  if (show === 'always' || worldId === null) return { visibility: 'party' };
  return { visibility: 'selected', audience: placeKey(worldId) };
}

/** Whether a reader at `place` is at the board's place or inside it (`ancestors`: the place and the nodes above it) */
export const isHere = (worldId: string | null, ancestors: readonly string[]): boolean => worldId !== null && ancestors.includes(worldId);
