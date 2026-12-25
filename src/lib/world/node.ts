/**
 * Entries of the world register (phase W0): the encrypted payload of
 * campaign content of kind 'world' and its strict parser.
 *
 * A node is a place, an organization or a person. `parentId` arranges the
 * hierarchy (a city lies in a kingdom, a troop is part of the city watch, a
 * person lives in a city); `wikiId` optionally links the node's article in
 * the codex. `image` and `memberOf` are for entries as a family tree (plan
 * documentation/20261224_plan_world_tree.md, phase 1): read and kept, not
 * written yet; what counts beside a linked article decides shown.ts.
 */
import { isObject, UUID } from '../validate';
import { parseWikiImage, type WikiImage } from '../wiki/imagePayload';
import { readAiMark, type AiMarked } from '../campaignContent/aiMark';

export const WORLD_NODE_VERSION = 1;

export const WORLD_PLACE_TYPES = ['plane', 'planet', 'continent', 'region', 'kingdom', 'duchy', 'city', 'village', 'street', 'cave', 'outpost', 'building'] as const;
export const WORLD_GROUP_TYPES = ['organization', 'military', 'authority', 'tribe'] as const;
export const WORLD_PERSON_TYPES = ['person', 'creature'] as const;
export const WORLD_TYPES = [...WORLD_PLACE_TYPES, ...WORLD_GROUP_TYPES, ...WORLD_PERSON_TYPES] as const;
export type WorldType = (typeof WORLD_TYPES)[number];

export const WORLD_LIMITS = { title: 200, summary: 1000, memberOf: 32 } as const;

export interface WorldNodePayload {
  v: 1;
  title: string;
  type: WorldType;
  /** Node above it (located in, part of, lives in); null at the top */
  parentId: string | null;
  summary: string;
  /** Linked wiki entry (campaign_content of kind 'wiki'), optional */
  wikiId: string | null;
  /** Its own picture; with a linked article the picture belongs to the article */
  image?: WikiImage;
  /** Organizations of the register it belongs to, besides those its article names */
  memberOf?: string[];
  /** Created through the assistant (`aiMark.ts`) */
  ai?: AiMarked['ai'];
}

const KEYS = ['v', 'title', 'type', 'parentId', 'summary', 'wikiId', 'image', 'memberOf', 'ai'];

const optionalId = (value: unknown): string | null | undefined => (value === null ? null : typeof value === 'string' && UUID.test(value) ? value.toLowerCase() : undefined);

function parseMemberOf(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > WORLD_LIMITS.memberOf) return null;
  const ids: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !UUID.test(entry)) return null;
    if (!ids.includes(entry.toLowerCase())) ids.push(entry.toLowerCase());
  }
  return ids;
}

export function parseWorldNode(value: unknown): WorldNodePayload | null {
  if (!isObject(value) || value.v !== WORLD_NODE_VERSION || !Object.keys(value).every((key) => KEYS.includes(key))) return null;
  if (typeof value.title !== 'string' || typeof value.summary !== 'string') return null;
  const title = value.title.trim();
  const summary = value.summary.trim();
  if (!title || title.length > WORLD_LIMITS.title || summary.length > WORLD_LIMITS.summary) return null;
  if (!(WORLD_TYPES as readonly unknown[]).includes(value.type)) return null;
  const parentId = optionalId(value.parentId);
  const wikiId = optionalId(value.wikiId);
  const mark = readAiMark(value.ai);
  if (parentId === undefined || wikiId === undefined || !mark) return null;
  const image = value.image === undefined ? undefined : parseWikiImage(value.image);
  const memberOf = value.memberOf === undefined ? undefined : parseMemberOf(value.memberOf);
  if (image === null || memberOf === null) return null;
  return { v: WORLD_NODE_VERSION, title, type: value.type as WorldType, parentId, summary, wikiId, ...(image ? { image } : {}), ...(memberOf ? { memberOf } : {}), ...mark };
}
