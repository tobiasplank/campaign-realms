/**
 * Browser side of an account change (src/lib/auth/accountGuard.ts): this page
 * belongs to an account that is no longer the one signed in. It drops its
 * keys, sends nothing more (`apiFetch`) and is loaded again for the new
 * account (OutdatedBar.astro), at once or when typed text was copied.
 */
import { cryptoMemoryStore } from './memoryStore';

/** Window event fired once when another account signed in */
export const ACCOUNT_CHANGED_EVENT = 'realm:account-changed';

let changed = false;

export const hasAccountChanged = (): boolean => changed;

export function announceAccountChange(): void {
  if (changed || typeof window === 'undefined') return;
  changed = true;
  cryptoMemoryStore.lock();
  window.dispatchEvent(new CustomEvent(ACCOUNT_CHANGED_EVENT));
}
