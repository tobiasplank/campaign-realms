/** Asks for the campaign's keys again (`KeyNotice`); its own file, so that no page loads the crypto for the notice alone */
import { loadIdentityState } from '../crypto/identity';
import { ensureCampaignKeys } from './keys';

/** Reports what it finds to `missingKeys`, which ends the notice and lets the views load again. Never asks for the vault password. */
export async function lookForKeys(userId: string, campaignId: string): Promise<void> {
  const state = await loadIdentityState(userId);
  if (state.state === 'unlocked') await ensureCampaignKeys(campaignId, state.identity);
}
