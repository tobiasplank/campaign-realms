/**
 * Entries of the world register (phase W0): the encrypted payload of
 * campaign content of kind 'world' and its strict parser.
 *
 * A node is a place, an organization or a person. `parentId` arranges the
 * hierarchy (a city lies in a kingdom, a troop is part of the city watch, a
 * person lives in a city); `wikiId` optionally links the node's article in
 * the codex.
 */

export const WORLD_NODE_VERSION = 1;

export const WORLD_PLACE_TYPES = ['plane', 'planet', 'continent', 'region', 'kingdom', 'duchy', 'city', 'village', 'cave', 'outpost', 'building'] as const;
export const WORLD_GROUP_TYPES = ['organization', 'military', 'authority', 'tribe'] as const;
export const WORLD_PERSON_TYPES = ['person', 'creature'] as const;
export const WORLD_TYPES = [...WORLD_PLACE_TYPES, ...WORLD_GROUP_TYPES, ...WORLD_PERSON_TYPES] as const;
export type WorldType = (typeof WORLD_TYPES)[number];

export const WORLD_LIMITS = { title: 200, summary: 1000 } as const;

export interface WorldNodePayload {
  v: 1;
  title: string;
  type: WorldType;
  /** Node above it (located in, part of, lives in); null at the top */
  parentId: string | null;
  summary: string;
  /** Linked wiki entry (campaign_content of kind 'wiki'), optional */
  wikiId: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEYS = ['v', 'title', 'type', 'parentId', 'summary', 'wikiId'];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const optionalId = (value: unknown): string | null | undefined => (value === null ? null : typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : undefined);

export function parseWorldNode(value: unknown): WorldNodePayload | null {
  if (!isObject(value) || value.v !== WORLD_NODE_VERSION || !Object.keys(value).every((key) => KEYS.includes(key))) return null;
  if (typeof value.title !== 'string' || typeof value.summary !== 'string') return null;
  const title = value.title.trim();
  const summary = value.summary.trim();
  if (!title || title.length > WORLD_LIMITS.title || summary.length > WORLD_LIMITS.summary) return null;
  if (!(WORLD_TYPES as readonly unknown[]).includes(value.type)) return null;
  const parentId = optionalId(value.parentId);
  const wikiId = optionalId(value.wikiId);
  if (parentId === undefined || wikiId === undefined) return null;
  return { v: WORLD_NODE_VERSION, title, type: value.type as WorldType, parentId, summary, wikiId };
}
