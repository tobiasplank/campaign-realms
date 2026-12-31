/**
 * Saves a level up so that a second try goes on where the first one stopped
 * (redesign, step 17). The checkpoint, the sheet and the card are stored one
 * after another; when the card fails, the sheet already has the new level. The
 * next try then makes no second checkpoint and leaves a sheet that is already
 * stored alone. One that was changed in between becomes its next revision.
 */
import { createCheckpoint, saveSection, saveSectionWithLog, type SectionHandle, type SectionValues } from '../../../lib/characters/client';
import type { Identity } from '../../../lib/crypto/identity';

type Sheet = SectionValues['sheet'];

interface Opened<T> {
  value: T;
  handle: SectionHandle;
}

export type SaveLevelUp = (
  next: { sheet: Sheet; card: SectionValues['card'] },
  /** Tells the campaign's log what a stored sheet changed */
  onSheet: (stored: { logId: string | null; before: Sheet; after: Sheet }) => Promise<void>,
) => Promise<void>;

export function levelUpSaving(characterId: string, opened: { sheet: Opened<Sheet>; card: Opened<SectionValues['card']> }, identity: Identity): SaveLevelUp {
  let checkpointed = false;
  let { sheet, card } = opened;
  return async (next, onSheet) => {
    if (!checkpointed) {
      // The state before the level up stays restorable: without its checkpoint nothing is stored
      await createCheckpoint(characterId, 'level_up');
      checkpointed = true;
    }
    if (JSON.stringify(sheet.value) !== JSON.stringify(next.sheet)) {
      const before = sheet.value;
      const { handle, logId } = await saveSectionWithLog(characterId, 'sheet', next.sheet, sheet.handle, identity);
      sheet = { value: next.sheet, handle };
      await onSheet({ logId, before, after: next.sheet });
    }
    if (JSON.stringify(card.value) !== JSON.stringify(next.card)) {
      card = { value: next.card, handle: await saveSection(characterId, 'card', next.card, card.handle, identity) };
    }
  };
}
