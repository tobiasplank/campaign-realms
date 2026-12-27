/**
 * What an editor of a shared planning entry tells the others about its text,
 * next to its name and cursor (awareness field `live`):
 *
 * `seed`: the stored version the shared document was filled from. Documents
 * filled from different versions must never be merged: Yjs would mix both.
 * `saved`: the newest stored version whose text the document holds. Whoever
 * saves may only replace a version its own text holds.
 */
import type { Awareness } from 'y-protocols/awareness';
import { isObject } from '../validate';

export interface LivePresence {
  session: string;
  seed: number;
  saved: number;
}

const isRevision = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function parsePresence(value: unknown): LivePresence | null {
  if (!isObject(value)) return null;
  const { session, seed, saved } = value;
  return typeof session === 'string' && isRevision(seed) && isRevision(saved) ? { session, seed, saved } : null;
}

/** What the other editors tell; pages from before this field tell nothing */
export function presences(awareness: Awareness): LivePresence[] {
  return [...awareness.getStates()].flatMap(([client, state]) => (client === awareness.clientID ? [] : (parsePresence(state.live) ?? [])));
}
