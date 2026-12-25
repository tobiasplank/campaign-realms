/**
 * Whether the member lacks a key of the campaign whose page is open. Without
 * it views decrypt nothing, and an empty list would look like "nothing there
 * yet", so the page and the empty lists that need the key say what is
 * missing instead (`KeyNotice`, `KeyEmpty`), and the views load again when it
 * arrives (`onKeysArrived`). `ensureCampaignKeys` reports what it found; other
 * campaigns a page looks into (characters elsewhere) don't count.
 */

import { CAMPAIGN_KEY_KINDS, type CampaignKeyKind } from '../../types/database.types';

/** `broken`: the own copy is there but does not open; `waiting`: another member has to hand it on */
export type MissingKeys = 'broken' | 'waiting' | null;

const found = new Map<string, Record<CampaignKeyKind, MissingKeys>>();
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

export function noteKeys(campaignId: string, { waiting, broken }: { waiting: readonly CampaignKeyKind[]; broken: readonly CampaignKeyKind[] }): void {
  const stateOf = (kind: CampaignKeyKind): MissingKeys => (broken.includes(kind) ? 'broken' : waiting.includes(kind) ? 'waiting' : null);
  const next = { campaign: stateOf('campaign'), dm: stateOf('dm') };
  const before = found.get(campaignId);
  if (CAMPAIGN_KEY_KINDS.every((kind) => (before?.[kind] ?? null) === next[kind])) return;
  found.set(campaignId, next);
  tell();
}

/** What is wrong with one key, or with any of them */
export function missingKeys(kind?: CampaignKeyKind): MissingKeys {
  const states = pageCampaign === null ? undefined : found.get(pageCampaign);
  if (!states) return null;
  if (kind) return states[kind];
  return states.campaign === 'broken' || states.dm === 'broken' ? 'broken' : (states.campaign ?? states.dm);
}

/** Calls `arrived` when a key the page's campaign lacked is there */
export function onKeysArrived(arrived: (campaignId: string) => void): () => void {
  const lacking = () => CAMPAIGN_KEY_KINDS.filter((kind) => missingKeys(kind) !== null);
  let [campaign, before] = [pageCampaign, lacking()];
  return onMissingKeys(() => {
    const now = lacking();
    const came = campaign === pageCampaign && before.some((kind) => !now.includes(kind));
    [campaign, before] = [pageCampaign, now];
    if (came && campaign !== null) arrived(campaign);
  });
}

export function onMissingKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
