/**
 * What waits in a campaign, as the browser asks for it: the overview lists it
 * (CampaignDashboard.tsx), and the menu counts it on every page of a DM role
 * (AttentionCount.tsx). The server can't judge sheets that break a rule; what
 * a browser found out about them is remembered for this tab, so the next page
 * needs no rules engine for the same number.
 */
import { fetchWire, type ErrorFactory } from '../api/client';
import { arr, looseObject, obj, str, type Parser } from '../api/wire';
import { tellCount } from '../ui/campaignEvents';
import type { AttentionCharacter, CampaignAttention } from './players';

export const dashboardError = (what: string): ErrorFactory => (status) => new Error(`${what} request failed (${status})`);
export const dashboardUrl = (campaignId: string) => `/api/campaigns/${campaignId}/dashboard`;

const attentionCharacterWire = obj({ characterId: str, publicId: str, at: str });
const attentionWire: Parser<CampaignAttention> = obj({
  partyRequests: arr(obj({ partyId: str, characterId: str, createdAt: str })),
  itemRequests: arr(obj({ characterId: str, createdAt: str })),
  unapproved: arr(attentionCharacterWire),
  proposals: arr(attentionCharacterWire),
});

export interface DashboardState {
  attention: CampaignAttention;
  /** DM roles: last heartbeat per member */
  presence: { userId: string; seenAt: string }[];
  /** Players: own completed characters without an approval of the current sheet */
  waiting: AttentionCharacter[];
  /** What decides whether a sheet waits (`sheetRulesMark`) */
  rules: string;
}

const dashboardStateWire: Parser<DashboardState> = looseObject({
  attention: attentionWire,
  presence: arr(obj({ userId: str, seenAt: str })),
  waiting: arr(attentionCharacterWire),
  rules: str,
});

export function fetchAttention(campaignId: string): Promise<DashboardState> {
  return fetchWire(dashboardUrl(campaignId), undefined, dashboardStateWire, dashboardError('attention'), { requireSuccess: true });
}

const storeKey = (campaignId: string) => `realm:waiting-sheets:${campaignId}`;
/** Which sheets were judged, in which state and by which rules */
const markOf = (rules: string, unapproved: readonly AttentionCharacter[]) => [...unapproved.map(({ characterId, at }) => `${characterId}@${at}`).sort(), rules].join(' ');

/** How many of these sheets wait for a DM role, as found out before in this tab; null when nobody looked yet */
export function knownWaiting(campaignId: string, rules: string, unapproved: readonly AttentionCharacter[], store: Pick<Storage, 'getItem'> = window.sessionStorage): number | null {
  if (unapproved.length === 0) return 0;
  try {
    const [, open, mark] = /^(\d+)\|(.*)$/s.exec(store.getItem(storeKey(campaignId)) ?? '') ?? [];
    return mark === markOf(rules, unapproved) ? Number(open) : null;
  } catch {
    return null;
  }
}

/** The next pages of this tab know how many of these sheets wait */
export function rememberWaiting(campaignId: string, rules: string, unapproved: readonly AttentionCharacter[], sheets: number, store: Pick<Storage, 'setItem'> = window.sessionStorage): void {
  try {
    store.setItem(storeKey(campaignId), `${sheets}|${markOf(rules, unapproved)}`);
  } catch {
    // Storage unavailable: the next page finds out again
  }
}

/** The menu shows it as well */
export function tellWaiting(campaignId: string, { attention, rules }: Pick<DashboardState, 'attention' | 'rules'>, sheets: number, store?: Pick<Storage, 'setItem'>): void {
  rememberWaiting(campaignId, rules, attention.unapproved, sheets, store);
  tellCount('characters', attention.partyRequests.length + attention.itemRequests.length + sheets);
}
