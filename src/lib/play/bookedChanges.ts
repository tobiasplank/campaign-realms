/**
 * Changes of DM roles this device has stored in a play state while their
 * requests may still wait on the server, because removing them failed
 * (src/components/play/usePlayRequests.ts). Kept until they are gone, so the
 * next page removes them and does not set their old values again. Only ids;
 * without storage the next page takes them over once more, as before.
 */
import { isUuid } from '../validate';

/** No more requests wait per character */
const KEPT = 100;
const keyOf = (characterId: string) => `realm-changes-stored:${characterId}`;

export function bookedChanges(characterId: string): ReadonlySet<string> {
  try {
    const kept: unknown = JSON.parse(window.localStorage.getItem(keyOf(characterId)) ?? '[]');
    return new Set(Array.isArray(kept) ? kept.filter(isUuid) : []);
  } catch {
    return new Set();
  }
}

function keep(characterId: string, ids: readonly string[]): void {
  try {
    if (ids.length === 0) window.localStorage.removeItem(keyOf(characterId));
    else window.localStorage.setItem(keyOf(characterId), JSON.stringify(ids.slice(-KEPT)));
  } catch {
    // They are taken over once more, as without this list
  }
}

/** The play state that holds these changes is stored */
export const rememberBooked = (characterId: string, ids: readonly string[]): void => keep(characterId, [...new Set([...bookedChanges(characterId), ...ids])]);

/** Their requests are gone from the server */
export const forgetBooked = (characterId: string, ids: readonly string[]): void => keep(characterId, [...bookedChanges(characterId)].filter((id) => !ids.includes(id)));
