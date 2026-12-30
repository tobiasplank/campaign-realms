/**
 * What waits for a member in all of their campaigns, on the page after signing
 * in (redesign, plan 20261230_plan_redesign_foundation.md, stage 3). The
 * server counts it without decrypting (`loadOpenItems`, players.ts); drafts
 * and requests for the crown join in the browser.
 */
export interface OpenItemsCampaign {
  id: string;
  isDm: boolean;
  /** Every change of a sheet waits for an approval (approvalMode.ts) */
  approvesAll: boolean;
  /** What decides whether a sheet waits (`sheetRulesMark`) */
  rules: string;
}

/** Sheets without an approval of their revision; whether they break a rule only a browser can tell (judgedSheets.ts) */
export interface UnjudgedSheets {
  campaignId: string;
  /** What they are judged by (`sheetRulesMark`) */
  rules: string;
  sheets: { characterId: string; publicId: string; at: string }[];
}

export interface OpenItems {
  items: OpenItem[];
  unjudged: UnjudgedSheets[];
}

export const COUNTED_ITEMS = ['approval', 'party', 'item', 'answer'] as const;
export type CountedItem = (typeof COUNTED_ITEMS)[number];

export type OpenItem =
  | { kind: CountedItem; campaignId: string; count: number; /** Missing when only the number is known */ at?: string }
  | { kind: 'proposal'; campaignId: string; characterId: string; publicId: string; at: string };

/** One item per campaign with its number and the newest time */
export function counted(kind: CountedItem, rows: readonly { campaignId: string; at: string }[]): OpenItem[] {
  const byCampaign = new Map<string, { count: number; at: string }>();
  for (const { campaignId, at } of rows) {
    const before = byCampaign.get(campaignId);
    byCampaign.set(campaignId, { count: (before?.count ?? 0) + 1, at: before && Date.parse(before.at) > Date.parse(at) ? before.at : at });
  }
  return [...byCampaign].map(([campaignId, item]) => ({ kind, campaignId, ...item }));
}

/** By campaign, for the browser to judge */
export function unjudgedOf(rows: readonly ({ campaignId: string; rules: string } & UnjudgedSheets['sheets'][number])[]): UnjudgedSheets[] {
  const byCampaign = new Map<string, UnjudgedSheets>();
  for (const { campaignId, rules, characterId, publicId, at } of rows) byCampaign.set(campaignId, { campaignId, rules, sheets: [...(byCampaign.get(campaignId)?.sheets ?? []), { characterId, publicId, at }] });
  return [...byCampaign.values()];
}

/** The campaign the member was in last, as long as it is still one of theirs */
export const lastVisited = <C extends { id: string }>(campaigns: readonly C[], visits: readonly { campaign_id: string; seen_at: string }[]): C | null => {
  const newest = [...visits].sort((a, b) => Date.parse(b.seen_at) - Date.parse(a.seen_at));
  for (const visit of newest) {
    const campaign = campaigns.find((item) => item.id === visit.campaign_id);
    if (campaign) return campaign;
  }
  return null;
};
