/**
 * One page of a browser stores a play state (S2, src/components/play/usePlayState.ts):
 * whoever holds this lock. Others may ask whether somebody does.
 */

/** Whether the browser can elect one writer; without it every page stores, as before */
export const sharing = () => typeof BroadcastChannel !== 'undefined' && typeof navigator !== 'undefined' && 'locks' in navigator;

export const playLock = (channel: string) => `realm-play:${channel}`;
export const characterChannel = (characterId: string) => `character:${characterId}`;

/** A page of this browser, this one included, stores the play state */
export const isStoredHere = async (channel: string): Promise<boolean> => sharing() && (await navigator.locks.request(playLock(channel), { ifAvailable: true }, (lock) => lock === null));

/** Runs in one window at a time: the others leave it to that one and don't load the same */
export async function inOneWindow(channel: string, run: () => Promise<void>): Promise<void> {
  if (!sharing()) return run();
  await navigator.locks.request(`realm-takeover:${channel}`, { ifAvailable: true }, (lock) => (lock ? run() : undefined));
}
