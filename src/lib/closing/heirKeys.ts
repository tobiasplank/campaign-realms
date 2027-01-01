/**
 * The DM key for whoever takes a campaign over (plan
 * documentation/20261225_plan_account_deletion.md, section 8). The browser of
 * the person wraps it while they ask for the deletion, because afterwards
 * nobody has their vault; the heir gets it only when the account is deleted.
 */
import { ensureCampaignKeys } from '../campaign/keys';
import { wrapCampaignKey } from '../crypto/campaignKeys';
import type { Identity } from '../crypto/identity';
import { keyTrust } from '../crypto/keyTrust';
import type { HeirKey, OwnCampaign } from './client';

/** Null when this browser can't: it lacks the key itself, or the member has no vault or another one than it knows */
export async function keyForHeir(campaign: OwnCampaign, heir: OwnCampaign['others'][number], identity: Identity): Promise<HeirKey | null> {
  const { publicKeys } = heir;
  if (!publicKeys || keyTrust(identity.userId).screen([{ userId: heir.id, publicKeys }]).trusted.length === 0) return null;
  const { dm } = (await ensureCampaignKeys(campaign.id, identity)).keys;
  if (!dm || dm.version !== campaign.dmKeyVersion) return null;
  const wrapped = await wrapCampaignKey(dm.key, { campaignId: campaign.id, keyKind: 'dm', keyVersion: dm.version }, heir.id, publicKeys);
  return { version: dm.version, wrapped, recipient: publicKeys.x25519PublicKey };
}
