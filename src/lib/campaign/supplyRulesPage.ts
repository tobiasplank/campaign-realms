/**
 * The supply rules (supplyRules.ts) of the page's campaign in the browser.
 * The server writes them on `<html>` like the units; a change of the
 * campaign's settings reaches open pages through the live stream.
 */
import { shared } from '../api/shared';
import { fetchWire } from '../api/client';
import { looseObject, narrowed } from '../api/wire';
import { subscribeRealtime } from '../realtime/client';
import { ServerMessageError } from '../ui/serverMessage';
import { ALL_SUPPLIES, parseSupplyRules, SUPPLIES, type SupplyRules } from './supplyRules';

let current: SupplyRules | null = null;
const readers = new Set<() => void>();

/** What holds on this page now; the same object until it changes */
export function pageSupplies(): SupplyRules {
  if (current === null) {
    const off = typeof document === 'undefined' ? [] : (document.documentElement.dataset.suppliesOff ?? '').split(' ');
    current = SUPPLIES.some((supply) => off.includes(supply)) ? { ammunition: !off.includes('ammunition'), food: !off.includes('food') } : ALL_SUPPLIES;
  }
  return current;
}

// A server from before these rules names none, and there everything counts
const rulesWire = looseObject({}, { supplies: narrowed(parseSupplyRules) });

/** The rules as they stand now, for whoever is about to book something */
export async function loadSupplies(campaignId: string): Promise<SupplyRules> {
  const { supplies = ALL_SUPPLIES } = await shared(`supplies:${campaignId}`, { campaignId, tables: ['campaigns'] }, () => fetchWire(`/api/campaigns/${campaignId}/character-rules`, undefined, rulesWire, (status, message) => new ServerMessageError(message ?? `supply rules: ${status}`)));
  const now = pageSupplies();
  if (campaignId === document.documentElement.dataset.suppliesOf && SUPPLIES.some((supply) => supplies[supply] !== now[supply])) {
    current = supplies;
    readers.forEach((read) => read());
  }
  return supplies;
}

let hangUp: (() => void) | null = null;

/** Hears of changes while somebody shows supplies */
export function onSuppliesChange(read: () => void): () => void {
  readers.add(read);
  const campaignId = document.documentElement.dataset.suppliesOf;
  if (!hangUp && campaignId)
    hangUp = subscribeRealtime(campaignId, {
      tables: ['campaigns'],
      onChange: () => void loadSupplies(campaignId).catch((err: unknown) => console.error('[campaign] Loading the supply rules failed:', err)),
    });
  return () => {
    readers.delete(read);
    if (readers.size > 0) return;
    hangUp?.();
    hangUp = null;
  };
}
