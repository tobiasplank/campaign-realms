/**
 * Places and links on a map (plan 09, building plan 2): what players may
 * know stands in the map, everything else in the row of kind 'map_secret'
 * that only DM roles read.
 *
 * Nothing in the map may tell that there is more: marks get ids without a
 * time in them (`crypto.randomUUID`) and a new one when they are uncovered,
 * they stand in the order of these ids, and a hidden mark never changes the
 * map, so its revision and time stay as they are.
 */
import type { MapLink, MapPayload, MapPlace, MapSecretPayload } from './map';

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

/** Both parts together. A mark standing in both (a save that ended halfway) counts once. */
export function mergeMarks(map: MapPayload, secret: MapSecretPayload | null): MapMarks {
  const shared = sharedOf(map);
  const hidden = secret ?? EMPTY;
  const places = new Set(shared.places.map((place) => place.nodeId));
  const links = new Set(shared.links.map(linkKey));
  return {
    placeId: shared.placeId ?? hidden.placeId,
    places: [...shared.places, ...hidden.places.filter((place) => !places.has(place.nodeId))],
    links: [...shared.links, ...hidden.links.filter((link) => !links.has(linkKey(link)))],
  };
}

const byId = <T extends { id: string }>(list: readonly T[]): T[] => [...list].sort((a, b) => (a.id < b.id ? -1 : 1));

/**
 * Parts the marks again. `previous` is the map as stored: only marks players
 * already know there keep their id. Marks of deleted places and maps go.
 */
export function splitMarks(marks: MapMarks, previous: MapPayload, known: KnownTargets, newId: () => string): { shared: MapMarks; hidden: MapMarks } {
  const seen = new Set([...sharedOf(previous).places, ...previous.links].map((mark) => mark.id));
  const part = <T extends { id: string }>(list: readonly T[], knownOf: (mark: T) => Known) => ({
    shared: byId(list.filter((mark) => knownOf(mark) === 'shared').map((mark) => (seen.has(mark.id) ? mark : { ...mark, id: newId() }))),
    hidden: byId(list.filter((mark) => knownOf(mark) === 'hidden')),
  });
  const places = part(marks.places, (place) => known.place(place.nodeId));
  const links = part(marks.links, (link) => known.map(link.mapId));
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

  // Marks players no longer see go into the DM part first, beside those still waiting to be uncovered
  const places = new Set(next.hidden.places.map((place) => place.nodeId));
  const links = new Set(next.hidden.links.map(linkKey));
  const both: MapMarks = {
    placeId: next.hidden.placeId ?? before.placeId,
    places: byId([...next.hidden.places, ...before.places.filter((place) => !places.has(place.nodeId))]),
    links: byId([...next.hidden.links, ...before.links.filter((link) => !links.has(linkKey(link)))]),
  };
  if (!same(before, both)) steps.push({ secret: secretOf(both) });
  const { placeId, places: shared, links: sharedLinks } = next.shared;
  const { places: _before, ...rest } = stored.map;
  steps.push({ map: { ...rest, placeId, links: sharedLinks, ...(shared.length > 0 ? { places: shared } : {}) } });
  if (!same(both, next.hidden)) steps.push({ secret: secretOf(next.hidden) });
  return steps;
}
