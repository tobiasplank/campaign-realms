/**
 * A page whose list of players and characters could not be read opens all the
 * same (`Unread.astro` with `players`). Where a view would say that there are
 * no characters, or offer an empty choice, it says this instead.
 */
export const playersUnread = (): string | null => (typeof document === 'undefined' ? null : (document.querySelector('[data-players-unread]')?.getAttribute('data-players-unread') ?? null));
