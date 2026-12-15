/** Public keys of campaign members for comparing fingerprints (phase 12) */
import type { CampaignRole } from '../../types/database.types';
import type { PublicIdentityKeys } from '../crypto/fingerprint';
import { fetchWire } from '../api/client';
import { arr, looseObject, narrowed, nullable, obj, str } from '../api/wire';
import { toCampaignRole } from './roles';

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

const memberKeysWire = looseObject({
  members: arr(
    obj({
      userId: str,
      name: str,
      role: nullable(narrowed(toCampaignRole)),
      publicKeys: nullable(obj({ x25519PublicKey: str, mlkemPublicKey: str, ed25519PublicKey: str, mldsaPublicKey: str })),
    }),
  ),
});

export async function fetchMemberKeys(campaignId: string): Promise<MemberKeys[]> {
  const body = await fetchWire(`/api/campaigns/${campaignId}/member-keys`, undefined, memberKeysWire, (status, message) => new Error(message ?? String(status)), { requireSuccess: true });
  return body.members;
}
