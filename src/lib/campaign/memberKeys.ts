/** Public keys of campaign members for comparing fingerprints (phase 12) */
import type { CampaignRole } from '../../types/database.types';
import type { PublicIdentityKeys } from '../crypto/fingerprint';

export interface MemberKeys {
  userId: string;
  name: string;
  role: CampaignRole | null;
  /** All four public keys, or null while the member has no keys */
  publicKeys: Required<PublicIdentityKeys> | null;
}

/** Response of GET /api/campaigns/<id>/member-keys (members only) */
export interface MemberKeysResponse {
  members: MemberKeys[];
}

export async function fetchMemberKeys(campaignId: string): Promise<MemberKeys[]> {
  const response = await fetch(`/api/campaigns/${campaignId}/member-keys`, { headers: { Accept: 'application/json' } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; error?: string } & Partial<MemberKeysResponse>;
  if (!response.ok || !body.success) throw new Error(body.error ?? response.statusText);
  return body.members ?? [];
}
