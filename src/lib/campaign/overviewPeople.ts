/**
 * What the islands of the campaign's overview tell each other about people
 * (redesign, stage 5): the dashboard knows who is ready and online and has
 * opened the cards, the group shows it with each character, and the latest
 * lines of the table show their pictures. Stays in this page.
 */
import type { PortraitRef } from '../rules/srd521/portrait';
import type { PlayerReadiness } from './readiness';

export interface OverviewFace {
  ownerId: string;
  name: string;
  portrait: PortraitRef | null;
  art?: string;
}

export interface OverviewPeople {
  /** One line per player, as far as the reader may know; null until it is known */
  readiness: readonly PlayerReadiness[] | null;
  faces: readonly OverviewFace[];
  /** Opens what a player still has to do */
  showReasons: ((userId: string) => void) | null;
}

const NOBODY: OverviewPeople = { readiness: null, faces: [], showReasons: null };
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

/** The picture beside a line of the table: the named character, else any of the same member */
export function faceOf(faces: readonly OverviewFace[], ownerId: string, characterName?: string): OverviewFace | null {
  const own = faces.filter((face) => face.ownerId === ownerId);
  return own.find((face) => face.name === characterName) ?? own[0] ?? null;
}
