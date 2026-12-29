/**
 * "Later" on the question about an edit of a DM role (EditTakeover.tsx): this
 * tab doesn't ask about the same edit again on every page. The own sheet
 * offers it (EditArrived.tsx), a new tab or a newer edit asks anew. Keeps
 * ids and a number only.
 */
import type { EditRef } from './editWire';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const keyOf = (characterId: string) => `realm:edit-later:${characterId}`;
const valueOf = ({ id, revision }: EditRef) => `${id}:${revision}`;

function tabStore(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    // Blocked storage: every page asks
    return null;
  }
}

export function putOffEdit(characterId: string, edit: EditRef, store: Store | null = tabStore()): void {
  try {
    store?.setItem(keyOf(characterId), valueOf(edit));
  } catch {
    // Full storage: every page asks
  }
}

export const isPutOff = (characterId: string, edit: EditRef, store: Store | null = tabStore()): boolean => store?.getItem(keyOf(characterId)) === valueOf(edit);

export const askAgain = (characterId: string, store: Store | null = tabStore()): void => store?.removeItem(keyOf(characterId));
