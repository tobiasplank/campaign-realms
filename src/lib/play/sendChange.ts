/**
 * What a DM role changed on a player's sheet since the last request, sent to
 * the owner's browser (requests.ts). `baseline` is the state everything sent
 * so far leads to; a change that could not be sent goes along with the next.
 */
import { playPatch, type PlayRequestBody } from './requests';
import type { CharacterPlayState } from './state';

/** Returns whether there was anything to send. `back`: all of it only takes earlier changes back */
export async function sendChange(baseline: { current: CharacterPlayState | null }, value: CharacterPlayState, send: (body: PlayRequestBody) => Promise<void>, back = false, now = Date.now()): Promise<boolean> {
  const before = baseline.current;
  baseline.current = value;
  if (!before) return false;
  const { patch, merge } = playPatch(before, value);
  const merges = Object.keys(merge).length > 0;
  if (Object.keys(patch).length === 0 && !merges) return false;
  try {
    await send({ kind: 'change', patch, ...(merges ? { merge } : {}), at: now, ...(back ? { back: true } : {}) });
  } catch (err) {
    // Unless the owner stored a newer state meanwhile, from which everything is measured anew
    if (baseline.current === value) baseline.current = before;
    throw err;
  }
  return true;
}
