/**
 * Gives DM roles the play state of a character that stored its first one
 * outside its own page (src/components/encounters/CharacterLink.tsx). Without
 * it they would count what the character wore before until its page opens.
 */
import { ensureCampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import { CharacterApiError } from './client';
import { shareSection } from './sharing';
import { PLAY_STATE_SHARE, type CharacterRecord } from './wire';

/** Done as well when another page shared it first */
export async function shareState(campaignId: string, record: CharacterRecord, identity: Identity): Promise<void> {
  const keys = await ensureCampaignKeys(campaignId, identity);
  await shareSection(record, PLAY_STATE_SHARE, keys, identity).catch((err: unknown) => {
    if (!(err instanceof CharacterApiError && err.status === 409)) throw err;
  });
}
