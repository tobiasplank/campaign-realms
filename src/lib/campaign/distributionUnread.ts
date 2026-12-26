/**
 * Entries that don't open while distributing (plan 06, section 5c): whose
 * they are, and whether the member already agreed to go on without them.
 * The consent names single entries, so one that turns up later asks again.
 */
import type { StoredInventoryEntry } from './inventoryWire';
import { entryHolder } from './inventoryStore';

export interface UnreadHolder {
  /** `waiting` for a member who wraps the entries for the current key, or `damaged` for good */
  state: 'waiting' | 'damaged';
  entryIds: readonly string[];
}

export type UnreadHolders = ReadonlyMap<string, UnreadHolder>;

interface Opened {
  unread: readonly { entry: StoredInventoryEntry }[];
  damagedHolders: readonly string[];
}

/** Whether an entry can change what its holder has; a declined or withdrawn request never does (the server asks the same, `private.lacks_storage_key`) */
export const mayCount = (entry: Pick<StoredInventoryEntry, 'status'>): boolean => entry.status !== 'declined' && entry.status !== 'withdrawn';

/** The closed entries of one reading that may count, by holder */
export function unreadOf(opened: Opened): UnreadHolders {
  const holders = new Map<string, UnreadHolder>();
  for (const { entry } of opened.unread) {
    if (!mayCount(entry)) continue;
    const holder = entryHolder(entry);
    holders.set(holder, { state: opened.damagedHolders.includes(holder) ? 'damaged' : 'waiting', entryIds: [...(holders.get(holder)?.entryIds ?? []), entry.id] });
  }
  return holders;
}

/** What is known after some holders were read again: theirs is replaced, the others' stays */
export const rereadUnread = (current: UnreadHolders, reread: (holder: string) => boolean, next: UnreadHolders): UnreadHolders =>
  new Map([...[...current].filter(([holder]) => !reread(holder)), ...next]);

/** Closed entries of these holders; accepting them all is what "go on anyway" means */
export const unreadIds = (unread: UnreadHolders, holders: readonly string[]): string[] => holders.flatMap((holder) => unread.get(holder)?.entryIds ?? []);

/** Whether something would be taken from a holder with a closed entry the member hasn't agreed to */
export const needsConsent = (unread: UnreadHolders, givers: readonly string[], accepted: readonly string[]): boolean => unreadIds(unread, givers).some((id) => !accepted.includes(id));
