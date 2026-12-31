/**
 * What the islands of a campaign page tell each other about people (redesign,
 * stage 5): on the overview the dashboard knows who is ready and online and
 * has opened the cards, the group shows it with each character, and the lines
 * of the table show their pictures. On other pages the column "At the table"
 * opens the cards itself (useTablePeople.ts). Stays in this page.
 */
import type { PortraitRef } from '../rules/srd521/portrait';
import type { PlayerReadiness } from './readiness';

export interface OverviewFace {
  /** The character */
  id: string;
  ownerId: string;
  name: string;
  portrait: PortraitRef | null;
  art?: string;
}

export interface OverviewPeople {
  /** One line per player, as far as the reader may know; null until it is known */
  readiness: readonly PlayerReadiness[] | null;
  faces: readonly OverviewFace[];
  /** Profile pictures by member, for whoever plays no character */
  avatars: ReadonlyMap<string, string>;
  /** Opens what a player still has to do */
  showReasons: ((userId: string) => void) | null;
}

const NOBODY: OverviewPeople = { readiness: null, faces: [], avatars: new Map(), showReasons: null };
let people = NOBODY;
const listeners = new Set<() => void>();

export function setOverviewPeople(next: OverviewPeople): void {
  people = next;
  for (const listener of listeners) listener();
}

export const overviewPeople = (): OverviewPeople => people;
/** The page's first paint, on the server too */
export const noOverviewPeople = (): OverviewPeople => NOBODY;

export function onOverviewPeople(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Profile pictures of those who have one */
export const avatarsOf = (members: readonly { id: string; avatarUrl: string | null }[]): ReadonlyMap<string, string> => new Map(members.flatMap(({ id, avatarUrl }) => (avatarUrl ? [[id, avatarUrl] as const] : [])));

/**
 * The character beside a line of the table: the named one and no other, so a
 * roll of a character who has left never shows somebody else; a line without
 * a character's name takes any of the same member.
 */
export function faceOf(faces: readonly OverviewFace[], ownerId: string, characterName?: string): OverviewFace | null {
  const own = faces.filter((face) => face.ownerId === ownerId);
  return (characterName ? own.find((face) => face.name === characterName) : own[0]) ?? null;
}

/** Characters whose cards could be opened, as faces */
export const facesOf = (records: readonly { id: string; owner: { id: string } }[], cards: ReadonlyMap<string, Omit<OverviewFace, 'ownerId' | 'id'>>): OverviewFace[] =>
  records.flatMap((record) => {
    const card = cards.get(record.id);
    return card ? [{ id: record.id, ownerId: record.owner.id, name: card.name, portrait: card.portrait, art: card.art }] : [];
  });
