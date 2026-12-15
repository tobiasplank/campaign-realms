/**
 * Repair offers at the table (src/lib/items/repairOffers.ts, plan
 * 20261215_plan_play_streams_and_casting.md, phase R):
 * - `RepairLinkContext`: campaign, character and identity of the own
 *   character in a campaign; the repair dialog sends offers through it;
 * - `useRepairOffers`: the owner's browser loads offers for the character,
 *   resolves each spell's repair power from its own rules content and keeps
 *   them until the player chose an item or declined.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { RulesContent } from '../../lib/rules/srd521/content';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import { repairPowerOf, type RepairSpell } from '../../lib/items/care';
import { deleteRepairOffers, fetchRepairOffers, openRepairOffer, repairOfferBody, sendRepairOffer } from '../../lib/items/repairOffers';
import { useRealtime } from '../../lib/realtime/useRealtime';

export interface RepairLink {
  campaignId: string;
  characterId: string;
  identity: Identity;
}

export const RepairLinkContext = createContext<RepairLink | null>(null);
export const useRepairLink = () => useContext(RepairLinkContext);

const OFFER_TABLES = ['character_repair_offers'] as const;

export interface OpenRepairOffer {
  id: string;
  caster: string;
  spell: RepairSpell;
}

/** Offers a repair to another character of the campaign, sealed with the campaign key */
export async function offerRepair(link: RepairLink, characterId: string, spell: string, level: number, caster: string): Promise<void> {
  const keys = await ensureCampaignKeys(link.campaignId, link.identity);
  const campaignKey = keys.keys.campaign;
  if (!campaignKey) throw new Error('campaign key missing');
  await sendRepairOffer(campaignKey.key, characterId, campaignKey.version, repairOfferBody(spell, level, caster));
}

export function useRepairOffers(link: RepairLink | null, content: RulesContent, enabled: boolean): { offers: OpenRepairOffer[]; answer: (id: string) => void } {
  const active = enabled && link !== null;
  const [run, setRun] = useState(0);
  const [offers, setOffers] = useState<OpenRepairOffer[]>([]);
  const seen = useRef(new Set<string>());
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(link?.campaignId ?? null, OFFER_TABLES, reload, { enabled: active, throttleMs: 300 });

  useEffect(() => {
    if (!active || !link) return;
    void (async () => {
      const stored = (await fetchRepairOffers(link.characterId)).filter((item) => !seen.current.has(item.id) && item.senderId !== link.identity.userId);
      if (stored.length === 0) return;
      const keys = await ensureCampaignKeys(link.campaignId, link.identity);
      const campaignKey = keys.keys.campaign;
      if (!campaignKey) return;
      const opened: OpenRepairOffer[] = [];
      const unusable: string[] = [];
      for (const item of stored) {
        seen.current.add(item.id);
        const body = await openRepairOffer(campaignKey.key, link.characterId, campaignKey.version, item);
        // The power comes from the owner's own rules content, never from the offer
        const data = body ? (content.get('spell', body.spell)?.data ?? null) : null;
        const power = body ? repairPowerOf(body.spell, data) : null;
        if (body && power) opened.push({ id: item.id, caster: body.caster, spell: { ref: body.spell, level: body.level, power } });
        else unusable.push(item.id);
      }
      if (opened.length > 0) setOffers((list) => [...list, ...opened]);
      await deleteRepairOffers(link.characterId, unusable);
    })().catch((err) => console.error('[repair] Loading repair offers failed:', err));
  }, [active, link, content, run]);

  const answer = useCallback(
    (id: string) => {
      setOffers((list) => list.filter((offer) => offer.id !== id));
      if (link) void deleteRepairOffers(link.characterId, [id]).catch((err) => console.error('[repair] Removing a repair offer failed:', err));
    },
    [link],
  );
  return { offers, answer };
}
