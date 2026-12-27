/**
 * Parking a character in reserve from the roster's menu (plan
 * documentation/20261215_plan_homebrew_mechanics_and_reserve.md, G), apart
 * from the handover dialog, which loads only when it opens.
 */
import type { TranslationDictionary } from '../../i18n/en';
import { CharacterApiError, setCharacterReserve } from '../../lib/characters/client';
import { showFailure, showUndoToast } from '../../lib/ui/toast';

type Labels = TranslationDictionary['characters']['handover'];

/** The server's own words; 500 and 422 come from the browser and say nothing to a member */
const isHandoverRefusal = (err: unknown): err is CharacterApiError => err instanceof CharacterApiError && err.status !== 500 && err.status !== 422;
export const handoverError = (err: unknown, fallback: string) => (isHandoverRefusal(err) ? err.message : fallback);

/**
 * Parks a character in reserve or takes it out again; the toast takes it
 * back. `onDone` reloads the list.
 */
export async function changeReserve(characterId: string, campaignId: string, reserve: boolean, labels: Labels, onDone: () => void): Promise<void> {
  const apply = (value: boolean) => setCharacterReserve(characterId, value ? campaignId : null);
  try {
    await apply(reserve);
    onDone();
    showUndoToast(reserve ? labels.reserved : labels.unreserved, async () => {
      try {
        await apply(!reserve);
        onDone();
      } catch (err) {
        console.error('[characters] Taking back the reserve change failed:', err);
        showFailure(err, labels.reserveFailed, isHandoverRefusal(err));
      }
    });
  } catch (err) {
    console.error('[characters] Changing the reserve failed:', err);
    showFailure(err, labels.reserveFailed, isHandoverRefusal(err));
  }
}
