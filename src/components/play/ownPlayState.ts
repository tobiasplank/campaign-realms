/**
 * The player's own play state when another device stored it first: the pages
 * that store it (the sheet and the fight) read the newest one and put their
 * changes on top, or tell the member that only loading the page helps
 * (`usePlayState`).
 */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/characters';
import { fetchOwnCharacter, openOwnSection } from '../../lib/characters/client';
import type { StoredSection } from '../../lib/characters/wire';
import type { Identity } from '../../lib/crypto/identity';
import type { CharacterPlayState } from '../../lib/play/state';
import { showLastingToast } from '../../lib/ui/toast';
import { reloadPage } from '../../lib/ui/unsavedText';
import type { PlayStateRebase } from './usePlayState';

/** `onStored` hears of the section the changes go on top of */
export const ownRebase = (characterId: string, identity: Identity, onStored: (stored: StoredSection) => void): PlayStateRebase<CharacterPlayState> => ({
  newest: async () => {
    const stored = (await fetchOwnCharacter(characterId))?.sections.state;
    if (!stored) return null;
    const opened = await openOwnSection(characterId, 'state', stored, identity);
    if (!opened.ok || opened.rollback) return null;
    onStored(stored);
    return { value: opened.value, handle: opened.handle };
  },
  load: async () => {
    const { samePlayState, rebasePlayState } = await import('../../lib/play/rebase');
    return { same: samePlayState, rebase: rebasePlayState };
  },
});

export function showSheetConflict(dictionary: Pick<TranslationDictionary, 'characters' | 'ui'>): void {
  showLastingToast(dictionary.characters.play.changedElsewhere, { label: dictionary.ui.reload, run: reloadPage }, 'warning', 'sheet-conflict');
}
