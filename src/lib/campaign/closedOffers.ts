/**
 * Offers whose hint the member closed on this device
 * (src/components/campaign/workspace/OwnOffers.tsx): only ids, the newest
 * ones. Without storage a hint comes back on the next page.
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
    // Nothing is lost: the hint shows once more
  }
}
