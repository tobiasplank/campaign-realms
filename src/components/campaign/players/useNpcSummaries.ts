/**
 * The campaign's NPCs as far as the caller knows them (plan
 * 20261211_plan_phaseP2e_npcs, phase P2e-5): name and role from the card
 * (null while the card is hidden from the caller), who plays them and
 * whether the caller acts for them. Reloads on change signals.
 */
import { useEffect, useState } from 'react';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { fetchNpcs, openNpcSection } from '../../../lib/npcs/client';
import type { PortraitRef } from '../../../lib/rules/srd521/parse';
import { useRealtime } from '../../../lib/realtime/useRealtime';

export interface NpcSummary {
  id: string;
  publicId: string;
  /** Null when the caller can't open the card */
  name: string | null;
  role: string;
  portrait: PortraitRef | null;
  /** Painted species portrait shown without an own portrait */
  art?: string;
  /** Class level; null for NPCs without class levels */
  level: number | null;
  controllerId: string | null;
  canPlay: boolean;
  revealed: boolean;
}

const LIVE = ['campaign_npcs', 'characters', 'character_key_grants'] as const;

export function useNpcSummaries(campaignId: string, identity: Identity): NpcSummary[] {
  const [npcs, setNpcs] = useState<NpcSummary[]>([]);
  const [run, setRun] = useState(0);
  useRealtime(campaignId, LIVE, () => setRun((count) => count + 1), { throttleMs: 1500 });
  useEffect(() => {
    let active = true;
    (async () => {
      const [list, keys] = await Promise.all([fetchNpcs(campaignId), ensureCampaignKeys(campaignId, identity)]);
      return Promise.all(
        list.records.map(async (record): Promise<NpcSummary> => {
          const card = await openNpcSection(record, 'card', list, keys, identity).catch(() => null);
          return {
            id: record.id,
            publicId: record.publicId,
            name: card?.ok ? card.value.name : null,
            role: card?.ok ? card.value.classLabel : '',
            portrait: card?.ok ? card.value.portrait : null,
            ...(card?.ok && card.value.art ? { art: card.value.art } : {}),
            level: card?.ok && record.settings.combat === 'build' ? card.value.level : null,
            controllerId: record.settings.controllerId,
            canPlay: record.settings.canPlay,
            revealed: record.settings.revealed,
          };
        }),
      );
    })()
      .then((next) => active && setNpcs(next))
      .catch((err) => console.warn('[npcs] Loading NPC summaries failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, run]);
  return npcs;
}
