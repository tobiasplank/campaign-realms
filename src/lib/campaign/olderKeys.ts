/** Opens the caller's copies of earlier key versions (`loadOlderCampaignKeys`); apart from `keys.ts`, because only fights from before a key change need them */
import { arr, int, looseObject, obj, str } from '../api/wire';
import { unwrapOlderCampaignKey } from '../crypto/campaignKeys';
import type { Identity } from '../crypto/identity';
import { KeyWrapError } from '../crypto/keyWrap';
import { campaignKeysUrl } from './invites';
import { keyKindWire, request } from './keys';

export async function openOlderKeys(campaignId: string, identity: Identity): Promise<Map<string, Uint8Array>> {
  const { older } = await request(`${campaignKeysUrl(campaignId)}?older=1`, {}, looseObject({ older: arr(obj({ keyKind: keyKindWire, keyVersion: int, wrappedKey: str })) }));
  const keys = new Map<string, Uint8Array>();
  for (const copy of older) {
    try {
      keys.set(`${copy.keyKind}:${copy.keyVersion}`, await unwrapOlderCampaignKey(copy.wrappedKey, { campaignId, keyKind: copy.keyKind, keyVersion: copy.keyVersion }, identity.userId, identity.privateKeys));
    } catch (err) {
      if (!(err instanceof KeyWrapError)) throw err;
    }
  }
  return keys;
}
