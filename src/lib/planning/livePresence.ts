/**
 * What an editor of a shared planning entry tells the others about its text,
 * next to its name and cursor (awareness field `live`):
 *
 * `seed`: the stored version the shared document was filled from. Documents
 * filled from different versions must never be merged: Yjs would mix both.
 * `saved`: the newest stored version whose text the document holds. Whoever
 * saves may only replace a version its own text holds.
 * `state`: how far that text went (Yjs snapshot: what was written and what
 * was deleted). A document that is not as far lacks a change that got lost on
 * the way, although nothing else shows it, and does not hold that version yet.
 * `cut`: too much was deleted to name it all. Then only the document itself,
 * as an answer from that editor, shows that nothing is missing.
 */
import * as Y from 'yjs';
import type { Awareness } from 'y-protocols/awareness';
import { base64ToBytes, bytesToBase64 } from '../crypto/encoding';
import { isObject } from '../validate';

/** Room for some hundred editors or more than a thousand places with deletions; every move of the caret carries it */
const STATE_MAX = 8_000;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

export interface LivePresence {
  session: string;
  seed: number;
  saved: number;
  /** Base64; pages from before 2026-12-28 don't send it */
  state?: string;
  cut?: true;
}
/** What `state` and `cut` say, without the rest */
export type LiveReach = Pick<LivePresence, 'state' | 'cut'>;

const isRevision = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

export function parsePresence(value: unknown): LivePresence | null {
  if (!isObject(value)) return null;
  const { session, seed, saved, state, cut } = value;
  if (typeof session !== 'string' || !isRevision(seed) || !isRevision(saved)) return null;
  return { session, seed, saved, ...(typeof state === 'string' && state.length <= STATE_MAX && BASE64.test(state) ? { state, ...(cut === true ? { cut } : {}) } : {}) };
}

/** How far the document is, for the others */
export function stateOf(doc: Y.Doc): LiveReach {
  const now = Y.snapshot(doc);
  const state = bytesToBase64(Y.encodeSnapshot(now));
  if (state.length <= STATE_MAX) return { state };
  return { state: bytesToBase64(Y.encodeSnapshot(Y.createSnapshot(Y.createDeleteSet(), now.sv))), cut: true };
}

/** Whether the document is as far as another one; damaged statements ask for nothing. `answered`: that editor just sent its document */
export function reaches(doc: Y.Doc, { state, cut }: LiveReach, answered = false): boolean {
  if (state === undefined) return true;
  if (cut && !answered) return false;
  try {
    const [own, other] = [Y.snapshot(doc), Y.decodeSnapshot(base64ToBytes(state))];
    const written = [...other.sv].every(([client, clock]) => (own.sv.get(client) ?? 0) >= clock);
    // Neighbouring deletions are one range in `own`, so each of theirs lies within one
    const deleted = [...other.ds.clients].every(([client, ranges]) => ranges.every(({ clock, len }) => own.ds.clients.get(client)?.some((mine) => mine.clock <= clock && clock + len <= mine.clock + mine.len) ?? false));
    return written && deleted;
  } catch {
    return true;
  }
}

/** What the other editors tell; pages from before this field tell nothing */
export function presences(awareness: Awareness): LivePresence[] {
  return [...awareness.getStates()].flatMap(([client, state]) => (client === awareness.clientID ? [] : (parsePresence(state.live) ?? [])));
}
