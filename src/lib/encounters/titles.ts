/**
 * Titles of the campaign's encounters for the log and the dashboard: the
 * title is inside each encounter's encrypted start event and is read in
 * the browser with the campaign key.
 */
import { ensureCampaignKeys, loadOlderCampaignKeys } from '../campaign/keys';
import { decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { campaignPath } from '../campaign/invites';
import { parseEventBody } from './events';
import { fetchWire } from '../api/client';
import { arr, int, looseObject, obj, str } from '../api/wire';

const startsWire = looseObject({ starts: arr(obj({ encounterId: str, keyVersion: int, iv: str, ciphertext: str })) });

/** Route of the running fight with all its events; the fight page asks for it early (src/lib/api/early.ts) */
export const runningFightPath = (campaignId: string): string => `/api/campaigns/${campaignId}/encounters`;
export const encountersPath = (campaignPublicId: string): string => `${campaignPath(campaignPublicId)}/encounters`;

export async function loadEncounterTitles(campaignId: string, identity: Identity): Promise<Map<string, string>> {
  const body = await fetchWire(`/api/campaigns/${campaignId}/encounters?titles=1`, undefined, startsWire, () => new Error('loading encounter titles failed'), { requireSuccess: true });
  const key = (await ensureCampaignKeys(campaignId, identity)).keys.campaign;
  const titles = new Map<string, string>();
  if (!key) return titles;
  // Paused and older fights may have started before a key change
  const older = body.starts.some((start) => start.keyVersion !== key.version) ? await loadOlderCampaignKeys(campaignId, identity) : null;
  await Promise.all(
    body.starts.map(async (start) => {
      const opened = start.keyVersion === key.version ? key.key : older?.get(`campaign:${start.keyVersion}`);
      if (!opened) return;
      try {
        const event = parseEventBody(await decryptCampaignMessage(opened, start.ciphertext, start.iv), 'all');
        if (event?.t === 'start') titles.set(start.encounterId, event.title);
      } catch {
        // Unreadable start events stay unnamed
      }
    }),
  );
  return titles;
}
