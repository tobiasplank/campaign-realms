/**
 * Where organizations, persons and characters belong (places and
 * organizations, stage 1): the places of an organization with its seat, the
 * organization above it, memberships with a rank, and the order of an
 * organization's ranks. Stored in rows of kind 'world_ties' beside the
 * entries, at most one for every member and one for DM roles: what points at
 * something kept for DM roles, or is a secret itself, stands only in the
 * second one, and nothing in the first says so.
 *
 * Places keep `parentId` (node.ts). For organizations and persons it stays
 * as well, as the tie releases before this one understand (`mirrorOf`), and
 * counts beside the rows (`tiesBefore`): entries without rows read as
 * they always did.
 */
import { keyedRowId } from '../crypto/rowId';
import { UUID, isObject } from '../validate';
import type { CampaignContentVisibility } from '../../types/database.types';
import type { VisibilityOf } from './links';
import { WORLD_GROUP_TYPES, WORLD_PERSON_TYPES, WORLD_PLACE_TYPES } from './node';

export const TIE_LIMITS = { places: 16, member: 32, ranks: 24, rank: 80 } as const;

export interface Membership {
  /** The organization */
  id: string;
  rank?: string;
  /** Only DM roles know of it; never in the row every member reads */
  secret?: true;
}

export interface WorldTies {
  places: string[];
  /** One of `places`; null also where readers are not told */
  seat: string | null;
  /** The organization above an organization */
  partOf: string | null;
  member: Membership[];
  /** Ranks of an organization, highest first */
  ranks: string[];
  /** Of an organization for DM roles: those members may read once it is opened; what is missing here a DM kept back, or it is not known */
  shownRanks?: string[];
}

export const NO_TIES: WorldTies = { places: [], seat: null, partOf: null, member: [], ranks: [] };

/** Whose ties a row holds: an entry of the register or a player character */
export interface TieSubject {
  kind: 'world' | 'character';
  id: string;
}

/** Without a tie the row stays as an empty one, so every change of it is checked against the version it was made from */
export interface WorldTiesPayload {
  v: 1;
  of: TieSubject;
  places?: string[];
  seat?: string;
  partOf?: string;
  member?: Membership[];
  ranks?: string[];
  shownRanks?: string[];
}

const KEYS = ['v', 'of', 'places', 'seat', 'partOf', 'member', 'ranks', 'shownRanks'];

const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);
const isRank = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= TIE_LIMITS.rank && value === value.trim();

function parseList<T>(value: unknown, max: number, parse: (item: unknown) => T | null, keyOf: (item: T) => string): T[] | null {
  if (!Array.isArray(value) || value.length === 0 || value.length > max) return null;
  const list: T[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const parsed = parse(item);
    if (parsed === null || seen.has(keyOf(parsed))) return null;
    seen.add(keyOf(parsed));
    list.push(parsed);
  }
  return list;
}

function parseMembership(value: unknown): Membership | null {
  if (!isObject(value) || !isId(value.id) || Object.keys(value).some((key) => !['id', 'rank', 'secret'].includes(key))) return null;
  if (value.rank !== undefined && !isRank(value.rank)) return null;
  if (value.secret !== undefined && value.secret !== true) return null;
  return { id: value.id.toLowerCase(), ...(value.rank !== undefined ? { rank: value.rank } : {}), ...(value.secret ? { secret: true } : {}) };
}

export function parseWorldTies(value: unknown): WorldTiesPayload | null {
  if (!isObject(value) || value.v !== 1 || Object.keys(value).some((key) => !KEYS.includes(key))) return null;
  const { of } = value;
  if (!isObject(of) || (of.kind !== 'world' && of.kind !== 'character') || !isId(of.id) || Object.keys(of).length !== 2) return null;
  const payload: WorldTiesPayload = { v: 1, of: { kind: of.kind, id: of.id.toLowerCase() } };
  if (value.places !== undefined) {
    const places = parseList(value.places, TIE_LIMITS.places, (id) => (isId(id) ? id.toLowerCase() : null), (id) => id);
    if (!places) return null;
    payload.places = places;
  }
  if (value.seat !== undefined) {
    if (!isId(value.seat) || !payload.places?.includes(value.seat.toLowerCase())) return null;
    payload.seat = value.seat.toLowerCase();
  }
  if (value.partOf !== undefined) {
    if (!isId(value.partOf)) return null;
    payload.partOf = value.partOf.toLowerCase();
  }
  if (value.member !== undefined) {
    const member = parseList(value.member, TIE_LIMITS.member, parseMembership, ({ id }) => id);
    if (!member) return null;
    payload.member = member;
  }
  if (value.ranks !== undefined) {
    const ranks = parseList(value.ranks, TIE_LIMITS.ranks, (rank) => (isRank(rank) ? rank : null), (rank) => rank);
    if (!ranks) return null;
    payload.ranks = ranks;
  }
  if (value.shownRanks !== undefined) {
    const shown = parseList(value.shownRanks, TIE_LIMITS.ranks, (rank) => (isRank(rank) && payload.ranks?.includes(rank) ? rank : null), (rank) => rank);
    if (!shown) return null;
    payload.shownRanks = shown;
  }
  return payload;
}

/** The ties of a row; what is missing is empty */
export const tiesIn = ({ places = [], seat, partOf, member = [], ranks = [], shownRanks }: Omit<WorldTiesPayload, 'v' | 'of'>): WorldTies => ({ places, seat: seat ?? null, partOf: partOf ?? null, member, ranks, ...(shownRanks ? { shownRanks } : {}) });

export const tiesPayload = (of: TieSubject, { places, seat, partOf, member, ranks, shownRanks = [] }: WorldTies): WorldTiesPayload => ({
  v: 1,
  of: { kind: of.kind, id: of.id.toLowerCase() },
  ...(places.length > 0 ? { places } : {}),
  ...(seat ? { seat } : {}),
  ...(partOf ? { partOf } : {}),
  ...(member.length > 0 ? { member } : {}),
  ...(ranks.length > 0 ? { ranks } : {}),
  ...(shownRanks.length > 0 ? { shownRanks } : {}),
});

const membershipKey = ({ id, rank, secret }: Membership) => JSON.stringify([id, rank ?? null, secret ?? false]);
export const sameTies = (a: WorldTies, b: WorldTies): boolean =>
  a.seat === b.seat && a.partOf === b.partOf && a.places.join() === b.places.join() && a.member.map(membershipKey).join() === b.member.map(membershipKey).join() && JSON.stringify([a.ranks, a.shownRanks ?? []]) === JSON.stringify([b.ranks, b.shownRanks ?? []]);

/** What a form entered, as it may be stored: each once, no longer than allowed, a seat among the places */
export function cleanTies(ties: WorldTies, selfId: string): WorldTies {
  const others = (ids: readonly string[]) => [...new Set(ids.map((id) => id.toLowerCase()))].filter((id) => id !== selfId.toLowerCase());
  const places = others(ties.places).slice(0, TIE_LIMITS.places);
  const seat = ties.seat?.toLowerCase() ?? null;
  const ranks = [...new Set(ties.ranks.map((rank) => rank.trim()).filter(isRank))].slice(0, TIE_LIMITS.ranks);
  const member = others(ties.member.map(({ id }) => id))
    .slice(0, TIE_LIMITS.member)
    .map((id): Membership => {
      const found = ties.member.find((entry) => entry.id.toLowerCase() === id);
      const rank = found?.rank?.trim();
      return { id, ...(rank && isRank(rank) ? { rank } : {}), ...(found?.secret ? { secret: true } : {}) };
    });
  return { places, seat: seat && places.includes(seat) ? seat : null, partOf: others(ties.partOf ? [ties.partOf] : [])[0] ?? null, member, ranks };
}

/**
 * Several rows put together. The earlier ones count where two disagree: rows
 * for DM roles come first, because every save writes them first, so after an
 * interrupted one they are the newer ones.
 */
export function mergeTies(rows: readonly WorldTies[]): WorldTies {
  const member = new Map<string, Membership>();
  for (const row of rows) for (const entry of row.member) if (!member.has(entry.id)) member.set(entry.id, entry);
  const ranked = rows.find((row) => row.ranks.length > 0);
  return {
    places: [...new Set(rows.flatMap((row) => row.places))],
    seat: rows.find((row) => row.seat)?.seat ?? null,
    partOf: rows.find((row) => row.partOf)?.partOf ?? null,
    member: [...member.values()],
    ranks: ranked?.ranks ?? [],
    ...(ranked?.shownRanks ? { shownRanks: ranked.shownRanks } : {}),
  };
}

// ---------------------------------------------------------------------------
// The one link entries had before
// ---------------------------------------------------------------------------

const isPlace = (type: string | undefined) => (WORLD_PLACE_TYPES as readonly string[]).includes(type ?? '');
const isGroup = (type: string | undefined) => (WORLD_GROUP_TYPES as readonly string[]).includes(type ?? '');
const isPerson = (type: string | undefined) => (WORLD_PERSON_TYPES as readonly string[]).includes(type ?? '');

/** Whether an entry of this type has ties; places lie in what `parentId` names */
export const hasTies = (type: string): boolean => isGroup(type) || isPerson(type);

/** What `parentId` of an organization or person says: a place it is at, the organization above, or a membership */
export function tiesBefore(type: string, parentId: string | null, typeOf: (id: string) => string | undefined): WorldTies {
  if (!parentId || !hasTies(type)) return NO_TIES;
  const above = typeOf(parentId);
  if (isPlace(above)) return { ...NO_TIES, places: [parentId], seat: isGroup(type) ? parentId : null };
  if (!isGroup(above)) return NO_TIES;
  return isGroup(type) ? { ...NO_TIES, partOf: parentId } : { ...NO_TIES, member: [{ id: parentId }] };
}

/** Everything known of an entry: its rows, and `parentId` beside them */
export function tiesOf(rows: readonly WorldTies[], type: string, parentId: string | null, typeOf: (id: string) => string | undefined): WorldTies {
  const stored = mergeTies(rows);
  const before = tiesBefore(type, parentId, typeOf);
  // Rows with places say themselves whether one of them is the seat
  return mergeTies([stored, stored.places.length > 0 ? { ...before, seat: null } : before]);
}

const named = ({ places, partOf, member }: WorldTies): string[] => [...places, ...(partOf ? [partOf] : []), ...member.map(({ id }) => id)];

/**
 * `parentId` for releases before this one: always one of the ties, so read
 * beside the rows it adds nothing. Of an entry every member reads it is made
 * from the ties they read (`splitTies`, `open`) and from nothing else, so it
 * is the same whether DM roles know of more or not. Where it named something
 * that is no tie (a person above, something these keys don't open) it stays
 * while the entry has none. `before`: the entry as it was.
 */
export function mirrorOf(ties: WorldTies, before: { parentId: string | null; ties: WorldTies } | null): string | null {
  const first = ties.seat ?? named({ ...ties, member: ties.member.filter((entry) => !entry.secret) })[0];
  if (first) return first;
  return before?.parentId && !named(before.ties).includes(before.parentId) ? before.parentId : null;
}

// ---------------------------------------------------------------------------
// Who reads which tie
// ---------------------------------------------------------------------------

export interface SplitTies {
  /** The row every member reads */
  open: WorldTies;
  /** The row for DM roles */
  hidden: WorldTies;
}

/**
 * Where ties belong. Those of an entry for DM roles are all theirs. Of an
 * entry every member reads, those that point at something for DM roles and
 * secret memberships are. A target nobody can find stays where it was
 * (`stored`: the row every member reads now): unknown is not the same as open.
 * A rank members read already stays where they read it, or its absence would
 * tell them that somebody bears it in secret (`isHiddenRank`: `hiddenRanks`).
 * An organization for DM roles keeps which ones they may read later (`shownRanks`).
 */
export function splitTies(visibility: CampaignContentVisibility, ties: WorldTies, stored: WorldTies | null, visibilityOf: VisibilityOf, isHiddenRank: (rank: string) => boolean = () => false): SplitTies {
  if (visibility === 'gm') {
    const { places, seat, partOf, member, ranks } = ties;
    const shownRanks = ranks.filter((rank) => !isHiddenRank(rank));
    return { open: NO_TIES, hidden: { places, seat, partOf, member, ranks, ...(shownRanks.length > 0 ? { shownRanks } : {}) } };
  }
  const before = new Set(stored ? named(stored) : []);
  const isOpen = (id: string) => {
    const target = visibilityOf(id);
    return target === undefined ? before.has(id) : target !== 'gm';
  };
  const openMember = (entry: Membership) => !entry.secret && isOpen(entry.id);
  const openPlaces = ties.places.filter(isOpen);
  const hiddenPlaces = ties.places.filter((id) => !isOpen(id));
  const [seat, partOf] = [ties.seat, ties.partOf];
  const openRanks = ties.ranks.filter((rank) => stored?.ranks.includes(rank) || !isHiddenRank(rank));
  return {
    open: { places: openPlaces, seat: seat && openPlaces.includes(seat) ? seat : null, partOf: partOf && isOpen(partOf) ? partOf : null, member: ties.member.filter(openMember), ranks: openRanks },
    hidden: { places: hiddenPlaces, seat: seat && hiddenPlaces.includes(seat) ? seat : null, partOf: partOf && !isOpen(partOf) ? partOf : null, member: ties.member.filter((entry) => !openMember(entry)), ranks: openRanks.length < ties.ranks.length ? ties.ranks : [] },
  };
}

/** Somebody who may belong to an organization, as far as DM roles know */
export interface TieBearer {
  visibility: CampaignContentVisibility;
  ties?: WorldTies;
}

/** Ranks of an organization that its members read at somebody who bears them */
export function openlyBorne(groupId: string, bearers: Iterable<TieBearer>): Set<string> {
  const ranks = new Set<string>();
  for (const { visibility, ties } of bearers) {
    const entry = ties?.member.find(({ id }) => id === groupId);
    if (entry?.rank && !entry.secret && visibility !== 'gm') ranks.add(entry.rank);
  }
  return ranks;
}

/**
 * Which ranks of an organization only DM roles know of: those that nobody
 * bears openly although somebody bears them, and those that stood only in
 * the row for DM roles so far without a word that members may read them
 * (`shownRanks`). One a DM entered now and nobody bears is open.
 */
export function hiddenRanks(group: { id: string; tieRows?: { party: readonly { ties: WorldTies }[]; gm: readonly { ties: WorldTies }[] } }, bearers: Iterable<TieBearer>): (rank: string) => boolean {
  const all = [...bearers];
  const open = openlyBorne(group.id, all);
  const borne = new Set(all.flatMap(({ ties }) => ties?.member.find(({ id }) => id === group.id)?.rank ?? []));
  const shown = new Set([...(group.tieRows?.party ?? []).flatMap((row) => row.ties.ranks), ...(group.tieRows?.gm ?? []).flatMap((row) => row.ties.shownRanks ?? [])]);
  const apart = (group.tieRows?.gm ?? []).flatMap((row) => row.ties.ranks).filter((rank) => !shown.has(rank));
  return (rank) => (borne.has(rank) ? !open.has(rank) : apart.includes(rank));
}

/**
 * Id of a new row. Made with the DM key for both, so of two DM roles who
 * create it at once one is refused, and no player can take it beforehand or
 * ask the server whether it is there (rowId.ts).
 */
export const tiesRowId = (campaignId: string, of: TieSubject, scope: 'party' | 'gm', dmKey: Uint8Array): Promise<string> => keyedRowId(`world-ties-${scope}`, campaignId, `${of.kind}:${of.id}`, dmKey);
