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
import { keyedRowId } from '../crypto/rowId';
import { UUID, isObject } from '../validate';
import type { CampaignContentVisibility } from '../../types/database.types';
import { parseWorldNotes, type WorldNotesPayload } from './notes';
import { parseWorldOpened, type WorldOpenedPayload } from './opened';
import { parseWorldSecret, type WorldSecretPayload } from './secret';
import { parseHiddenWhereabouts, type HiddenWhereaboutsPayload } from './whereabouts';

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

/** Id of a new row of hidden links (rowId.ts); stored rows are found by the entry they name, never by their id */
export const linksRowId = (campaignId: string, worldId: string, dmKey: Uint8Array): Promise<string> => keyedRowId('world-links', campaignId, worldId, dmKey);

/** Every shape of a 'world_secret' row */
export type WorldSecretRow = WorldSecretPayload | WorldLinksPayload | HiddenWhereaboutsPayload | WorldNotesPayload | WorldOpenedPayload;

export const parseWorldSecretRow = (value: unknown): WorldSecretRow | null => parseWorldSecret(value) ?? parseWorldLinks(value) ?? parseHiddenWhereabouts(value) ?? parseWorldNotes(value) ?? parseWorldOpened(value);

export const isPersonSecret = (payload: WorldSecretRow): payload is WorldSecretPayload => 'npcId' in payload;

export const isWorldLinks = (payload: WorldSecretRow): payload is WorldLinksPayload => 'worldId' in payload && !isPersonSecret(payload);

export const isHiddenWhereabouts = (payload: WorldSecretRow): payload is HiddenWhereaboutsPayload => 'whereabouts' in payload;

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

/** Hears before anything is stored whose links players still receive although they are hidden by now */
export type OnHiding = (names: string[]) => void;

/**
 * Stands where a hidden place or person was (shops, notice boards, origins of
 * quests), the same for all of them: readers see that there is one ("unknown
 * place"), never which. No entry has this id, so releases that don't know it
 * show the same.
 */
export const HIDDEN_LINK = '00000000-0000-0000-0000-000000000000';

/** The link itself, null where only `HIDDEN_LINK` stands */
export const knownLink = (id: string | null | undefined): string | null => (id && id !== HIDDEN_LINK ? id : null);

/** Whether the row players read names a link that belongs into the row for DM roles */
export const stillNamed = <F extends string>(fields: readonly F[], hidden: Record<F, string | null>, stored: Record<F, string | null> | null | undefined): boolean => fields.some((field) => hidden[field] && knownLink(stored?.[field]));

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
    const secret = id === HIDDEN_LINK ? false : target === undefined ? stored?.[field] !== id : target === 'gm';
    (secret ? open : hidden)[field] = null;
  }
  return { open, hidden };
}

/** Says in the row players read that a hidden link stands there */
export function marked<F extends string>(fields: readonly F[], { open, hidden }: Split<Record<F, string | null>>): Split<Record<F, string | null>> {
  const named = { ...open };
  for (const field of fields) if (hidden[field]) named[field] = HIDDEN_LINK;
  return { open: named, hidden };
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
