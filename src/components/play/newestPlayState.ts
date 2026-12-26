/**
 * Reads the player's play state as the server holds it now and puts the
 * changes of this page on top. Loaded only when a save was refused
 * (`ownPlayState.ts`), so the pages stay small.
 */
import { fetchOwnCharacter, openOwnSection } from '../../lib/characters/client';
import type { StoredSection } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import { catchUp, type CaughtUp, type LocalChanges } from '../../lib/play/rebase';

export async function onNewest(characterId: string, identity: Identity, onStored: (stored: StoredSection) => void, local: LocalChanges): Promise<CaughtUp | 'current' | null> {
  const stored = (await fetchOwnCharacter(characterId))?.sections.state;
  if (!stored) return null;
  const opened = await openOwnSection(characterId, 'state', stored, identity);
  if (!opened.ok || opened.rollback) return null;
  const caught = catchUp(local, { value: opened.value, handle: opened.handle });
  if (caught && caught !== 'current') onStored(stored);
  return caught;
}
