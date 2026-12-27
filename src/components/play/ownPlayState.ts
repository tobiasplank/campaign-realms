/**
 * The player's own play state when another device stored it first: the pages
 * that store it (the sheet and the fight) put their changes on top of the
 * newest one, or tell the member that only loading the page helps
 * (`usePlayState`).
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import type { StoredSection } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterPlayState } from '../../lib/play/state';
import { showLastingToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';
import type { PlayStateRebase } from './usePlayState';

/** `onStored` hears of the section the changes go on top of */
export const ownRebase =
  (characterId: string, identity: Identity, onStored: (stored: StoredSection) => void): PlayStateRebase<CharacterPlayState> =>
  async (local) => {
    // A release since the page opened may have taken the file away: then only loading the page helps
    const code = await import('./newestPlayState').catch(() => null);
    return code && code.onNewest(characterId, identity, onStored, local);
  };

/** `own`: something the member changed here is not stored; what a DM role changed is applied again once the page is loaded */
export function showSheetConflict(dictionary: Pick<TranslationDictionary, 'characters' | 'ui'>, own: boolean): void {
  const { changedElsewhere, newerElsewhere } = dictionary.characters.play;
  showLastingToast(own ? changedElsewhere : newerElsewhere, { label: dictionary.ui.reload, run: reloadPage }, 'warning', 'sheet-conflict');
}
