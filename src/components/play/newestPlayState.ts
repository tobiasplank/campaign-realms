/**
 * Reads the player's play state as the server holds it now and puts the
 * changes of this page on top. Loaded only when a save was refused or the
 * member comes back to the page (`ownPlayState.ts`), so the pages stay small.
 */
import { nullable, looseObject } from '../../lib/api/wire';
import { CharacterApiError, openOwnSection, request, type SectionHandle } from '../../lib/characters/client';
import { storedSectionWire, type StoredSection } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import { catchUp, type CaughtUp, type LocalChanges } from '../../lib/play/rebase';

/** The section when the server holds another one than `held`, 'held' when not, null when it is gone */
async function fetchNewer(characterId: string, { keyVersion, revision }: SectionHandle): Promise<StoredSection | 'held' | null> {
  try {
    const { stored } = await request(`/api/characters/${characterId}/sections/state?keyVersion=${keyVersion}&revision=${revision}`, { method: 'GET' }, looseObject({ stored: nullable(storedSectionWire) }));
    return stored ?? 'held';
  } catch (err) {
    if (err instanceof CharacterApiError && err.status === 404) return null;
    throw err;
  }
}

export async function onNewest(characterId: string, identity: Identity, onStored: (stored: StoredSection) => void, local: LocalChanges): Promise<CaughtUp | 'current' | null> {
  const stored = await fetchNewer(characterId, local.handle);
  if (stored === 'held') return 'current';
  if (!stored) return null;
  const opened = await openOwnSection(characterId, 'state', stored, identity);
  if (!opened.ok || opened.rollback) return null;
  const caught = catchUp(local, { value: opened.value, handle: opened.handle });
  if (caught && caught !== 'current') onStored(stored);
  return caught;
}
