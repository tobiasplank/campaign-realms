/**
 * Whether the member lacks a key of the campaign whose page is open. Without
 * it views decrypt nothing, and an empty list would look like "nothing there
 * yet", so the page and every empty state say what is missing instead
 * (`KeyNotice`, `EmptyArt`). `ensureCampaignKeys` reports what it found; other
 * campaigns a page looks into (characters elsewhere) don't count.
 */

/** `broken`: the own copy is there but does not open; `waiting`: another member has to hand it on */
export type MissingKeys = 'broken' | 'waiting' | null;

const found = new Map<string, MissingKeys>();
const listeners = new Set<() => void>();
let pageCampaign: string | null = null;

const tell = () => {
  for (const listener of listeners) listener();
};

/** The campaign this page belongs to */
export function setPageCampaign(campaignId: string): void {
  if (pageCampaign === campaignId) return;
  pageCampaign = campaignId;
  tell();
}

export function noteKeys(campaignId: string, { waiting, broken }: { waiting: readonly string[]; broken: readonly string[] }): void {
  const state: MissingKeys = broken.length > 0 ? 'broken' : waiting.length > 0 ? 'waiting' : null;
  if ((found.get(campaignId) ?? null) === state) return;
  found.set(campaignId, state);
  tell();
}

export const missingKeys = (): MissingKeys => (pageCampaign === null ? null : (found.get(pageCampaign) ?? null));

export function onMissingKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
