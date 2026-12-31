/**
 * Seals and opens what a rest of the group holds, with the campaign key
 * (plan 20261229_plan_shared_rest.md). The additional data binds campaign,
 * rest, key version and, for what it brings, the character, so the server
 * can't put one in another's place.
 */
import { decryptAesGcm, encryptPadded } from '../crypto/aes';
import { bytesToUtf8, utf8ToBytes } from '../crypto/encoding';
import { unpadPlaintext } from '../crypto/padding';
import { loadOlderCampaignKeys, type CampaignKeys } from '../campaign/keys';
import type { Identity } from '../crypto/identity';
import type { RestGains } from './gains';
import type { RestPlan } from './plan';
import type { SealedPart } from './wire';

const aad = (campaignId: string, restId: string, keyVersion: number, characterId: string | null) =>
  utf8ToBytes(`campaign-realms/rest/v1|${campaignId}|${restId}|${keyVersion}|${characterId === null ? 'plan' : `gains|${characterId}`}`);

async function seal(keys: CampaignKeys, restId: string, characterId: string | null, value: RestPlan | RestGains): Promise<SealedPart> {
  const campaign = keys.keys.campaign;
  if (!campaign) throw new Error('No campaign key');
  const sealed = await encryptPadded(campaign.key, utf8ToBytes(JSON.stringify(value)), aad(keys.campaignId, restId, campaign.version, characterId));
  return { keyVersion: campaign.version, iv: sealed.iv, ciphertext: sealed.ciphertext };
}

export const sealRestPlan = (keys: CampaignKeys, restId: string, plan: RestPlan): Promise<SealedPart> => seal(keys, restId, null, plan);
export const sealRestGains = (keys: CampaignKeys, restId: string, characterId: string, gains: RestGains): Promise<SealedPart> => seal(keys, restId, characterId, gains);

/** null when it can't be opened or `parse` refuses it. A rest may wait for its player longer than a key lasts */
export async function openRestPart<T>(keys: CampaignKeys, identity: Identity, restId: string, characterId: string | null, part: SealedPart, parse: (value: unknown) => T | null): Promise<T | null> {
  const campaign = keys.keys.campaign;
  const key = campaign?.version === part.keyVersion ? campaign.key : (await loadOlderCampaignKeys(keys.campaignId, identity)).get(`campaign:${part.keyVersion}`);
  if (!key) return null;
  try {
    return parse(JSON.parse(bytesToUtf8(unpadPlaintext(await decryptAesGcm(key, part, aad(keys.campaignId, restId, part.keyVersion, characterId))))));
  } catch {
    return null;
  }
}
