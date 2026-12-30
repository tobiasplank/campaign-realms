/**
 * What the member closed on this device: the hint of an offer
 * (src/components/campaign/workspace/OwnOffers.tsx) and the dialog of an asked
 * roll (src/components/play/AskedRolls.tsx). Only ids, the newest ones.
 * Without storage it comes back on the next page.
 */
import { isUuid } from '../validate';

const KEPT = 50;
const keyOf = (userId: string) => `realm-offers-closed:${userId}`;

export function closedOffers(userId: string): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(keyOf(userId)) ?? '[]');
    return new Set(Array.isArray(stored) ? stored.filter(isUuid) : []);
  } catch {
    return new Set();
  }
}

export function rememberClosed(userId: string, state: string): void {
  try {
    const rest = [...closedOffers(userId)].filter((id) => id !== state);
    window.localStorage.setItem(keyOf(userId), JSON.stringify([...rest, state].slice(-KEPT)));
  } catch {
    // Nothing is lost: it shows once more
  }
}
