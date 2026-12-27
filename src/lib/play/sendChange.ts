/**
 * What a DM role changed on a player's sheet since the last request, sent to
 * the owner's browser (requests.ts). Only what the DM role changed goes out:
 * neither what the player stored meanwhile nor what the sheet cuts to its
 * limits, which are not all known before the inventory is loaded.
 */
import { rebasePlayState } from './rebase';
import { applyPlayPatch, playPatch, type PlayPatch, type PlayMerge, type PlayRequestBody } from './requests';
import type { CharacterPlayState } from './state';

/** Where everything sent so far leads to; a change that could not be sent is not part of it and goes along with the next */
export interface Sent {
  /** Within the limits of the sheet, as it was shown: changes are measured from here */
  shown: CharacterPlayState;
  /** As the owner stored it, with nothing cut */
  full: CharacterPlayState;
}

const isEmpty = ({ patch, merge }: { patch: PlayPatch; merge: PlayMerge }) => Object.keys(patch).length === 0 && Object.keys(merge).length === 0;

/** Returns whether there was anything to send */
export async function sendChange(sent: { current: Sent | null }, value: CharacterPlayState, send: (body: PlayRequestBody) => Promise<void>, now = Date.now()): Promise<boolean> {
  const before = sent.current;
  if (!before) return false;
  const change = playPatch(before.shown, value);
  if (isEmpty(change)) return false;
  const { patch, merge } = change;
  const after: Sent = { shown: value, full: applyPlayPatch(before.full, patch, merge) ?? value };
  sent.current = after;
  try {
    await send({ kind: 'change', patch, ...(Object.keys(merge).length > 0 ? { merge } : {}), at: now });
  } catch (err) {
    // Unless the owner stored a newer state meanwhile, from which everything is measured anew
    if (sent.current === after) sent.current = before;
    throw err;
  }
  return true;
}

/**
 * The state to show when the owner stored a newer one (`newest`) or the
 * limits of the sheet changed (null). What the DM role changed since the last
 * request (`now`; null when nothing is shown yet) goes on top and stays to be
 * sent. Where both can't be told apart the DM role's value counts, as when
 * its request had arrived a moment earlier.
 */
export function takeState(sent: { current: Sent | null }, now: CharacterPlayState | null, newest: CharacterPlayState | null, normalize: (state: CharacterPlayState) => CharacterPlayState): CharacterPlayState | null {
  const before = sent.current;
  const full = newest ?? before?.full;
  if (!full) return null;
  const shown = normalize(full);
  sent.current = { shown, full };
  if (!before || !now) return shown;
  const change = playPatch(before.shown, now);
  if (isEmpty(change)) return shown;
  return normalize(rebasePlayState(before.shown, now, full) ?? applyPlayPatch(full, change.patch, change.merge) ?? full);
}
