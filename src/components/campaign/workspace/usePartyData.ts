/**
 * The adventuring parties of a campaign as its pages read them (plan section
 * 7.10, phase 10d; split from CampaignParties.tsx, so pages that only read
 * them load no forms).
 */
import { useCallback, useEffect, useState } from 'react';
import { cachedCampaignKeys, ensureCampaignKeys } from '../../../lib/campaign/keys';
import { fetchMemberships, loadParties, type OpenParty, type PartyMembership } from '../../../lib/campaign/parties';
import type { Identity } from '../../../lib/crypto/identity';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { localize, type LocalizedText } from '../../../lib/srd/content';

export interface PartyData {
  parties: OpenParty[];
  memberships: PartyMembership[];
  /** null while loading or when the parties can't be opened */
  ready: boolean;
  /** Loading failed; `reload` tries again */
  failed: boolean;
  reload: () => void;
  nameOf: (text: LocalizedText) => string;
}

const PARTY_TABLES = ['campaign_content', 'campaign_party_members'] as const;

/** Parties and memberships of a campaign, kept current through change signals */
export function usePartyData(campaignId: string, identity: Identity, locale: string): PartyData {
  const [parties, setParties] = useState<OpenParty[]>([]);
  const [memberships, setMemberships] = useState<PartyMembership[]>([]);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const nameOf = useCallback((text: LocalizedText) => localize(text, locale, ['en']), [locale]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const keys = cachedCampaignKeys(campaignId) ?? (await ensureCampaignKeys(campaignId, identity));
        const [loaded, rows] = await Promise.all([loadParties(campaignId, keys, identity, nameOf), fetchMemberships(campaignId)]);
        if (!active) return;
        setParties(loaded);
        setMemberships(rows);
        setReady(true);
        setFailed(false);
      } catch (err) {
        console.error('[parties] Loading the parties failed:', err);
        if (active) setFailed(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [campaignId, identity, nameOf, run]);

  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, PARTY_TABLES, reload, { throttleMs: 1000 });
  return { parties, memberships, ready, failed, reload, nameOf };
}
