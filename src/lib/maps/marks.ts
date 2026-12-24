/**
 * Places and links on a map (plan 09, building plan 2): what players may
 * know stands in the map, everything else in the row of kind 'map_secret'
 * that only DM roles read.
 *
 * Nothing in the map may tell that there is more: marks get ids without a
 * time in them (`crypto.randomUUID`) and a new one when they are uncovered,
 * they stand in the order of these ids, and a hidden mark never changes the
 * map, so its revision and time stay as they are. One exception on purpose:
 * a visible place tells that it has a map of its own (`ownMap`), so that the
 * window at it can show the map as not unlocked yet.
 */
import { HIDDEN_LIMITS, MAP_LIMITS, type MapLink, type MapPayload, type MapPlace, type MapSecretPayload } from './map';

/** Everything DM roles see on a map */
export interface MapMarks {
  /** Place the whole map shows */
  placeId: string | null;
  places: MapPlace[];
  links: MapLink[];
}

/** What players know of a place or a map: all of them may read it, not all of them, or it is deleted */
export type Known = 'shared' | 'hidden' | 'gone';
export interface KnownTargets {
  place: (id: string) => Known;
  map: (id: string) => Known;
}

const EMPTY: MapMarks = { placeId: null, places: [], links: [] };
const sharedOf = (map: MapPayload): MapMarks => ({ placeId: map.placeId, places: map.places ?? [], links: map.links });
const linkKey = (link: MapLink) => `${link.mapId} ${link.x} ${link.y}`;

const keysOfPlace = (place: MapPlace) => [place.id, place.nodeId];
const keysOfLink = (link: MapLink) => [link.id, linkKey(link)];

/** The first list and what of the second one isn't in it yet: the same mark counts once, also when it got a new id or moved */
function join<T>(first: readonly T[], second: readonly T[], keysOf: (mark: T) => string[]): T[] {
  const there = new Set(first.flatMap(keysOf));
  return [...first, ...second.filter((mark) => !keysOf(mark).some((key) => there.has(key)))];
}

/** Both parts together. A mark standing in both (a save that ended halfway) counts once. */
export function mergeMarks(map: MapPayload, secret: MapSecretPayload | null): MapMarks {
  const shared = sharedOf(map);
  const hidden = secret ?? EMPTY;
  return { placeId: shared.placeId ?? hidden.placeId, places: join(shared.places, hidden.places, keysOfPlace), links: join(shared.links, hidden.links, keysOfLink) };
}

/** Several DM parts of one map put together, the newest first: of a mark that stands in more than one the newest counts */
export const gatherSecrets = ([first, ...older]: readonly [MapSecretPayload, ...MapSecretPayload[]]): MapSecretPayload =>
  older.reduce((all, part) => ({ ...all, placeId: all.placeId ?? part.placeId, places: join(all.places, part.places, keysOfPlace), links: join(all.links, part.links, keysOfLink) }), first);

/** A DM part that holds nothing (any more) */
export const isEmptySecret = (secret: MapSecretPayload): boolean => secret.placeId === null && secret.places.length === 0 && secret.links.length === 0;
export const emptySecret = (mapId: string): MapSecretPayload => ({ v: 1, mapId, ...EMPTY });

/** True when someone adds marks past the limit; a map that is past it already can still be changed, and hiding is never refused */
export const tooManyMarks = (before: MapMarks, after: MapMarks): boolean =>
  (after.places.length > MAP_LIMITS.places && after.places.length > before.places.length) || (after.links.length > MAP_LIMITS.links && after.links.length > before.links.length);

/** The marks, each place telling whether it has a map of its own. `complete` is false while a map can't be opened: then nothing is taken back. */
export function withOwnMaps(marks: MapMarks, mapped: ReadonlySet<string>, complete: boolean): MapMarks {
  const places = marks.places.map(({ ownMap, ...place }): MapPlace => (mapped.has(place.nodeId) || (ownMap && !complete) ? { ...place, ownMap: true } : place));
  return { ...marks, places };
}

const byId = <T extends { id: string }>(list: readonly T[]): T[] => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

/**
 * Parts the marks again. `previous` is the map as stored: only marks players
 * already know there keep their id. Marks of deleted places and maps go. What
 * can't be shown because the map is full stays hidden, so uncovering one mark
 * never stops another from being hidden.
 */
export function splitMarks(marks: MapMarks, previous: MapPayload, known: KnownTargets, newId: () => string): { shared: MapMarks; hidden: MapMarks } {
  const seen = new Set([...sharedOf(previous).places, ...previous.links].map((mark) => mark.id));
  const part = <T extends { id: string }>(list: readonly T[], knownOf: (mark: T) => Known, room: number, hiddenRoom: number) => {
    const open = list.filter((mark) => knownOf(mark) === 'shared');
    const old = open.filter((mark) => seen.has(mark.id));
    const fresh = byId(open.filter((mark) => !seen.has(mark.id)));
    const free = Math.max(0, room - old.length);
    return {
      shared: byId([...old, ...fresh.slice(0, free).map((mark) => ({ ...mark, id: newId() }))]),
      hidden: byId([...list.filter((mark) => knownOf(mark) === 'hidden'), ...fresh.slice(free)].slice(0, hiddenRoom)),
    };
  };
  const places = part(marks.places, (place) => known.place(place.nodeId), MAP_LIMITS.places, HIDDEN_LIMITS.places);
  const links = part(marks.links, (link) => known.map(link.mapId), MAP_LIMITS.links, HIDDEN_LIMITS.links);
  const own = marks.placeId === null ? 'gone' : known.place(marks.placeId);
  return {
    shared: { placeId: own === 'shared' ? marks.placeId : null, places: places.shared, links: links.shared },
    hidden: { placeId: own === 'hidden' ? marks.placeId : null, places: places.hidden, links: links.hidden },
  };
}

const same = (a: MapMarks, b: MapMarks) =>
  JSON.stringify([a.placeId, byId(a.places), byId(a.links)]) === JSON.stringify([b.placeId, byId(b.places), byId(b.links)]);

/** One step of storing: the map as players read it, or the DM part */
export type MarkStep = { map: MapPayload } | { secret: MapSecretPayload };

/**
 * What has to be stored, in an order that loses no mark when it ends halfway:
 * a mark stands in its new part before it leaves the old one. The map is
 * stored only when something players see changed.
 */
export function markSteps(mapId: string, stored: { map: MapPayload; secret: MapSecretPayload | null }, next: { shared: MapMarks; hidden: MapMarks }): MarkStep[] {
  const before = stored.secret ?? EMPTY;
  const secretOf = (marks: MapMarks): MapSecretPayload => ({ v: 1, mapId, ...marks });
  const steps: MarkStep[] = [];
  if (same(sharedOf(stored.map), next.shared)) return same(before, next.hidden) ? [] : [{ secret: secretOf(next.hidden) }];

  // First the DM part: what it gets, and beside it what waits there until the map has it. Deleted marks don't wait.
  const withWaiting = <T extends { id: string }>(hidden: T[], old: T[], shown: T[], keysOf: (mark: T) => string[], room: number): T[] => {
    const uncovered = new Set(shown.flatMap(keysOf));
    return byId(join(hidden, old.filter((mark) => keysOf(mark).some((key) => uncovered.has(key))), keysOf).slice(0, room));
  };
  const both: MapMarks = {
    placeId: next.hidden.placeId ?? (before.placeId === next.shared.placeId ? before.placeId : null),
    places: withWaiting(next.hidden.places, before.places, next.shared.places, keysOfPlace, HIDDEN_LIMITS.places),
    links: withWaiting(next.hidden.links, before.links, next.shared.links, keysOfLink, HIDDEN_LIMITS.links),
  };
  if (!same(before, both)) steps.push({ secret: secretOf(both) });
  const { placeId, places: shared, links: sharedLinks } = next.shared;
  const { places: _before, ...rest } = stored.map;
  steps.push({ map: { ...rest, placeId, links: sharedLinks, ...(shared.length > 0 ? { places: shared } : {}) } });
  if (!same(both, next.hidden)) steps.push({ secret: secretOf(next.hidden) });
  return steps;
}
