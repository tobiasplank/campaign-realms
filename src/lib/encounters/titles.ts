/**
 * Titles of the campaign's encounters for the log and the dashboard: the
 * title is inside each encounter's encrypted start event and is read in
 * the browser with the campaign key.
 */
import { useEffect, useState } from 'react';
import { ensureCampaignKeys } from '../campaign/keys';
import { decryptCampaignMessage } from '../crypto/campaignCrypto';
import type { Identity } from '../crypto/identity';
import { campaignPath } from '../campaign/invites';
import { parseEventBody } from './events';

interface StartEnvelope {
  encounterId: string;
  keyVersion: number;
  iv: string;
  ciphertext: string;
}

export const encountersPath = (campaignPublicId: string): string => `${campaignPath(campaignPublicId)}/encounters`;

export async function loadEncounterTitles(campaignId: string, identity: Identity): Promise<Map<string, string>> {
  const response = await fetch(`/api/campaigns/${campaignId}/encounters?titles=1`, { headers: { Accept: 'application/json' } });
  const body = (await response.json().catch(() => ({}))) as { success?: boolean; starts?: StartEnvelope[] };
  if (!response.ok || !body.success) throw new Error('loading encounter titles failed');
  const key = (await ensureCampaignKeys(campaignId, identity)).keys.campaign;
  const titles = new Map<string, string>();
  if (!key) return titles;
  await Promise.all(
    (body.starts ?? []).map(async (start) => {
      if (start.keyVersion !== key.version) return;
      try {
        const event = parseEventBody(await decryptCampaignMessage(key.key, start.ciphertext, start.iv), 'all');
        if (event?.t === 'start') titles.set(start.encounterId, event.title);
      } catch {
        // Unreadable start events stay unnamed
      }
    }),
  );
  return titles;
}

/** Encounter titles, opened once a log entry names an encounter */
export function useEncounterTitles(campaignId: string, identity: Identity, needed: boolean): ReadonlyMap<string, string> {
  const [titles, setTitles] = useState<ReadonlyMap<string, string> | null>(null);
  useEffect(() => {
    if (!needed || titles !== null) return;
    loadEncounterTitles(campaignId, identity)
      .then(setTitles)
      .catch((err) => {
        console.warn('[logs] Opening encounter titles failed:', err);
        setTitles(new Map());
      });
  }, [needed, titles, campaignId, identity]);
  return titles ?? EMPTY;
}

const EMPTY: ReadonlyMap<string, string> = new Map();
