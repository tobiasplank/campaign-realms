/**
 * Links of a world register entry to something players can't read: the entry
 * above it or its codex article (plan 20261212_plan_alpha_launch, section 8;
 * hidden links of 2026-12-24). An entry every member reads must not name the
 * id of a place kept for DM roles, because players' browsers decrypt the
 * whole payload. Such ids are taken out of the entry and stored in a row of
 * kind 'world_secret' (visibility 'gm') with this shape.
 *
 * The shape differs from the person links in secret.ts, so both can stand
 * beside each other for one entry and a release that doesn't know it skips
 * the row. The entry itself always wins: a link named there counts, whatever
 * the row still says after an interrupted save.
 */
import { utf8ToBytes } from '../crypto/encoding';
import { hkdfSha256 } from '../crypto/kdf';
import { UUID, isObject } from '../validate';
import type { CampaignContentVisibility } from '../../types/database.types';
import { parseWorldSecret, type WorldSecretPayload } from './secret';

/** The links of an entry that point at other content */
export interface NodeLinks {
  parentId: string | null;
  wikiId: string | null;
}

export const LINK_FIELDS = ['parentId', 'wikiId'] as const;

export const NO_LINKS: NodeLinks = { parentId: null, wikiId: null };

export interface WorldLinksPayload {
  v: 1;
  worldId: string;
  /** Only hidden links are named; without any the row is empty, it stays while the entry exists */
  parentId?: string;
  wikiId?: string;
}

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export function parseWorldLinks(value: unknown): WorldLinksPayload | null {
  if (!isObject(value) || value.v !== 1 || !isId(value.worldId)) return null;
  if (Object.keys(value).some((key) => !['v', 'worldId', 'parentId', 'wikiId'].includes(key))) return null;
  const payload: WorldLinksPayload = { v: 1, worldId: value.worldId.toLowerCase() };
  for (const field of LINK_FIELDS) {
    const id = value[field];
    if (id === undefined) continue;
    if (!isId(id)) return null;
    payload[field] = id.toLowerCase();
  }
  return payload;
}

/**
 * Id of a new row of hidden links: the same for every DM role with this DM
 * key, so of two who create it at once one is refused. Players can't compute
 * it: with an id they know they could take it for a row of their own, which
 * keeps the link from being hidden, or ask the server whether it exists.
 * After a change of the DM key new rows get other ids; stored rows are found
 * by the entry they name, never by their id.
 */
export async function linksRowId(campaignId: string, worldId: string, dmKey: Uint8Array): Promise<string> {
  const bytes = await hkdfSha256(dmKey, utf8ToBytes(campaignId.toLowerCase()), utf8ToBytes(`campaign-realms/world-links/v1:${worldId.toLowerCase()}`), 16);
  // UUID version 8: bits of our own
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

/** Every shape of a 'world_secret' row */
export const parseWorldSecretRow = (value: unknown): WorldSecretPayload | WorldLinksPayload | null => parseWorldSecret(value) ?? parseWorldLinks(value);

export const isPersonSecret = (payload: WorldSecretPayload | WorldLinksPayload): payload is WorldSecretPayload => 'npcId' in payload;

export const sameLinks = (a: NodeLinks, b: NodeLinks): boolean => LINK_FIELDS.every((field) => a[field] === b[field]);

/** Who reads a row; undefined when there is no such row (deleted, or not stored yet) */
export type VisibilityOf = (id: string) => CampaignContentVisibility | undefined;

export interface Split<L> {
  /** Stays in the entry */
  open: L;
  /** Goes into the row for DM roles */
  hidden: L;
}

export type SplitLinks = Split<NodeLinks>;

/**
 * Where links belong, for everything players read that names entries of the
 * register or articles (world entries here, shops in src/lib/shops/links.ts):
 * a link to something for DM roles is hidden. A target nobody can find stays
 * where it was (`stored`: the links as they are on the server) and is hidden
 * in a new link: unknown is not the same as open.
 */
export function splitByReaders<F extends string>(fields: readonly F[], links: Record<F, string | null>, stored: Record<F, string | null> | null, visibilityOf: VisibilityOf): Split<Record<F, string | null>> {
  const open = { ...links };
  const hidden = { ...links };
  for (const field of fields) {
    const id = links[field];
    const target = id === null ? undefined : visibilityOf(id);
    const secret = target === undefined ? stored?.[field] !== id : target === 'gm';
    (secret ? open : hidden)[field] = null;
  }
  return { open, hidden };
}

/**
 * Where the links of an entry belong. Entries for DM roles keep all of them.
 * An article for some players stays open, as they need the link; readers who
 * can't open it don't see it (`loadWorldNodes`).
 */
export const splitLinks = (visibility: CampaignContentVisibility, links: NodeLinks, stored: NodeLinks | null, visibilityOf: VisibilityOf): SplitLinks =>
  visibility === 'gm' ? { open: { parentId: links.parentId, wikiId: links.wikiId }, hidden: { ...NO_LINKS } } : splitByReaders(LINK_FIELDS, { parentId: links.parentId, wikiId: links.wikiId }, stored, visibilityOf);

/**
 * Whether an entry can be stored like this without touching its row of hidden
 * links, for writers who may not change such rows (the assistant). A link
 * left in the row although the entry names it counts as untouched.
 */
export function fitsWithoutRow({ open, hidden }: SplitLinks, previous: { stored?: NodeLinks; links?: NodeLinks } | null): boolean {
  return LINK_FIELDS.every((field) => {
    const kept = previous?.links?.[field] ?? null;
    if (hidden[field]) return kept === hidden[field];
    return !kept || (open[field] !== null && previous?.stored?.[field] === open[field]);
  });
}
