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
let unlocked = false;

export const hasAccountChanged = (): boolean => changed;

/** Whether the new account unlocked its keys already, so this page needs no unlock step on the way */
export const newAccountUnlocked = (): boolean => unlocked;

export function announceAccountChange(itsKeysOpen = false): void {
  if (changed || typeof window === 'undefined') return;
  changed = true;
  unlocked = itsKeysOpen;
  cryptoMemoryStore.lock();
  window.dispatchEvent(new CustomEvent(ACCOUNT_CHANGED_EVENT));
}
