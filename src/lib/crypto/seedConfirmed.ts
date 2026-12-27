/**
 * Remembers on this device that a vault was set up without its 12 words being
 * confirmed as kept, for example because the page was loaded again while they
 * stood there. The vault step then says once how to get new ones. Only the
 * account's id is stored, never a word.
 */
const PREFIX = 'realm-seed-unconfirmed:';

type SeedStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** Without storage nothing is remembered, and the step goes on as before */
function withStore<T>(work: (store: SeedStore) => T, otherwise: T): T {
  try {
    return work(window.localStorage);
  } catch {
    return otherwise;
  }
}

export const noteSeedUnconfirmed = (userId: string): void => withStore((store) => store.setItem(PREFIX + userId, '1'), undefined);
export const isSeedUnconfirmed = (userId: string): boolean => withStore((store) => store.getItem(PREFIX + userId) !== null, false);
export const forgetSeedUnconfirmed = (userId: string): void => withStore((store) => store.removeItem(PREFIX + userId), undefined);
