/**
 * What a DM role changed on a player's sheet since the last request, sent to
 * the owner's browser (requests.ts). Only what the DM role changed goes out:
 * neither what the player stored meanwhile nor what the sheet cuts to its
 * limits, which are not all known before the inventory is loaded.
 *
 * A change counts exactly once. It stays in `open` from the moment it is sent
 * until the owner's browser stored it, so it shows on top of whatever that
 * browser stores without it; and it is repeated under the same id until the
 * server says that it has it, so a lost answer neither loses nor doubles it.
 * Where that can't be told any more, the DM role learns it.
 */
import { rebasePlayState } from './rebase';
import { applyPlayPatch, playPatch, RequestRefused, type PlayMerge, type PlayOutcome, type PlayPatch, type PlayRequestBody, type PlayRequestEnvelope } from './requests';
import type { CharacterPlayState } from './state';

type Normalize = (state: CharacterPlayState) => CharacterPlayState;

/** A change on its way: sent or about to be, and not known to be stored by the owner's browser */
export interface OpenChange {
  id: string;
  patch: PlayPatch;
  merge: PlayMerge;
  /** The server has it */
  arrived: boolean;
}

export interface Sent {
  /** What the owner stored, with nothing cut */
  full: CharacterPlayState;
  /** In the order they were sent, as the owner's browser applies them */
  open: readonly OpenChange[];
  /** Both together within the limits of the sheet, as it was shown: changes are measured from here */
  shown: CharacterPlayState;
  normalize: Normalize;
}

/** The way to the server */
export interface ChangeSender {
  seal: (body: PlayRequestBody, id: string) => Promise<PlayRequestEnvelope>;
  post: (envelope: PlayRequestEnvelope) => Promise<void>;
  outcomes: (ids: readonly string[]) => Promise<Record<string, PlayOutcome>>;
}

/** The server knows a finished change for two days, so an id is repeated for one at most */
const REPEAT_MAX_MS = 24 * 60 * 60 * 1000;
const AGAIN_MS = 2_000;
const AGAIN_MAX_MS = 60_000;

const isEmpty = ({ patch, merge }: { patch: PlayPatch; merge: PlayMerge }) => Object.keys(patch).length === 0 && Object.keys(merge).length === 0;
/** What the owner's browser makes of it: a change that leads to no valid state is left out there as well */
const withOpen = (full: CharacterPlayState, open: readonly OpenChange[]) => open.reduce((state, { patch, merge }) => applyPlayPatch(state, patch, merge) ?? state, full);

/** Brings a sealed change to the server; false when nobody can tell any more whether it arrived. Throws when it certainly did not */
async function deliver(envelope: PlayRequestEnvelope, sender: ChangeSender, onLost: () => void): Promise<boolean> {
  const since = Date.now();
  const has = async () => (await sender.outcomes([envelope.id]))[envelope.id] !== 'unknown';
  for (let wait = AGAIN_MS, first = true; ; first = false) {
    // A device may have slept through the time
    if (Date.now() - since > REPEAT_MAX_MS) return has().catch(() => false);
    try {
      await sender.post(envelope);
      return true;
    } catch (err) {
      if (err instanceof RequestRefused) {
        // Refused may also mean: here already
        const arrived = first ? false : await has().catch(() => null);
        if (arrived) return true;
        if (arrived === false) throw err;
      }
      console.error('[play] Sending a change got no answer:', err);
      onLost();
    }
    await new Promise((resolve) => setTimeout(resolve, wait));
    wait = Math.min(wait * 2, AGAIN_MAX_MS);
  }
}

/**
 * Sends what changed since the last request: 'nothing' when there is none,
 * 'arrived', or 'unclear' (the change is still in `open` then, for
 * `takeState` to take off). One at a time: a later change must not arrive
 * before an earlier one. `onLost`: an answer got lost, it is tried again.
 */
export async function sendChange(sent: { current: Sent | null }, value: CharacterPlayState, sender: ChangeSender, onLost: () => void = () => {}): Promise<{ id: string; result: 'arrived' | 'unclear' } | null> {
  const before = sent.current;
  if (!before) return null;
  const change = playPatch(before.shown, value);
  if (isEmpty(change)) return null;
  const { patch, merge } = change;
  const id = crypto.randomUUID();
  sent.current = { ...before, open: [...before.open, { id, patch, merge, arrived: false }], shown: value };
  // Newer states of the owner may have come meanwhile
  const update = (next: (open: readonly OpenChange[]) => OpenChange[]) => {
    if (sent.current) sent.current = { ...sent.current, open: next(sent.current.open) };
  };
  try {
    const envelope = await sender.seal({ kind: 'change', patch, ...(Object.keys(merge).length > 0 ? { merge } : {}), at: Date.now() }, id);
    if (!(await deliver(envelope, sender, onLost))) return { id, result: 'unclear' };
    update((open) => open.map((item) => (item.id === id ? { ...item, arrived: true } : item)));
    return { id, result: 'arrived' };
  } catch (err) {
    // Not sent, so it goes along with the next change
    update((open) => open.filter((item) => item.id !== id));
    if (sent.current) sent.current = { ...sent.current, shown: sent.current.normalize(withOpen(sent.current.full, sent.current.open)) };
    throw err;
  }
}

/** The changes the owner's browser may have stored by now: to ask for before its newest state is loaded */
export const arrivedIds = (sent: Sent | null): string[] => (sent?.open ?? []).filter((item) => item.arrived).map((item) => item.id);

/**
 * The state to show when the owner stored a newer one (`newest`), changes are
 * no longer open (`closed`: part of what the owner stored, or lost) or the
 * limits of the sheet changed. What the DM role changed since the last request
 * (`now`; null when nothing is shown yet) goes on top and stays to be sent.
 * Where both can't be told apart the DM role's value counts, as when its
 * request had arrived a moment earlier.
 */
export function takeState(
  sent: { current: Sent | null },
  now: CharacterPlayState | null,
  { newest, closed, normalize }: { newest: CharacterPlayState | null; closed: ReadonlySet<string>; normalize: Normalize },
): CharacterPlayState | null {
  const before = sent.current;
  const full = newest ?? before?.full;
  if (!full) return null;
  const open = (before?.open ?? []).filter((item) => !closed.has(item.id));
  const expected = withOpen(full, open);
  const shown = normalize(expected);
  sent.current = { full, open, shown, normalize };
  if (!before || !now) return shown;
  const change = playPatch(before.shown, now);
  if (isEmpty(change)) return shown;
  return normalize(rebasePlayState(before.shown, now, expected) ?? applyPlayPatch(expected, change.patch, change.merge) ?? expected);
}
