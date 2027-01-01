/**
 * Whether the member lacks a key of the campaign whose page is open. Without
 * it views decrypt nothing, and an empty list would look like "nothing there
 * yet", so the page and the empty lists that need the key say what is
 * missing instead (`KeyNotice`, `KeyEmpty`), and the views load again when it
 * arrives or is replaced (`onKeysArrived`). Rows that don't open although
 * the keys are there count as well (`hasUnreadRows`). `ensureCampaignKeys` reports what it found; other
 * campaigns a page looks into (characters elsewhere) don't count.
 */

import { CAMPAIGN_KEY_KINDS, type CampaignContentKind, type CampaignKeyKind } from '../../types/database.types';

/**
 * `broken`: the own copy is there but does not open and nobody else has one;
 * `lost`: nobody has the key any more; `gone`: neither, because it went with a deleted account; `held`: the own copy does not open and is
 * not replaced, but another member can open the content; `waiting`: another member has to hand it on
 */
export type MissingKeys = 'broken' | 'lost' | 'gone' | 'held' | 'waiting' | null;
/** The most serious first */
const STATES = ['broken', 'lost', 'gone', 'held', 'waiting'] as const;

/** `version`: of the key the member holds, null without one */
const found = new Map<string, Record<CampaignKeyKind, { missing: MissingKeys; version: number | null }>>();
/** Rows that did not open when they were last read, by campaign and row */
const unread = new Map<string, Map<string, CampaignContentKind>>();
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

/** What was found: the keys held and, by state, those that are not */
interface FoundKeys extends Record<(typeof STATES)[number], readonly CampaignKeyKind[]> {
  keys: Partial<Record<CampaignKeyKind, { version: number }>>;
}

/** What is wrong with one of these keys */
export const missingOf = (kinds: Pick<FoundKeys, (typeof STATES)[number]>, kind: CampaignKeyKind): MissingKeys => STATES.find((state) => kinds[state].includes(kind)) ?? null;

export function noteKeys(campaignId: string, kinds: FoundKeys): void {
  const stateOf = (kind: CampaignKeyKind) => ({ missing: missingOf(kinds, kind), version: kinds.keys[kind]?.version ?? null });
  const next = { campaign: stateOf('campaign'), dm: stateOf('dm') };
  const before = found.get(campaignId);
  if (CAMPAIGN_KEY_KINDS.every((kind) => (before?.[kind].missing ?? null) === next[kind].missing && before?.[kind].version === next[kind].version)) return;
  found.set(campaignId, next);
  tell();
}

/** What is wrong with one key, or with any of them */
export function missingKeys(kind?: CampaignKeyKind): MissingKeys {
  const states = pageCampaign === null ? undefined : found.get(pageCampaign);
  if (!states) return null;
  if (kind) return states[kind].missing;
  return STATES.find((state) => states.campaign.missing === state || states.dm.missing === state) ?? null;
}

/** Whether the keys of a campaign were asked for on this page */
export const keysAsked = (campaignId: string): boolean => found.has(campaignId);

/** A row was read: rows that don't open must never look like "nothing there yet" */
export function noteRow(campaignId: string, id: string, kind: CampaignContentKind, opened: boolean): void {
  const rows = unread.get(campaignId) ?? new Map<string, CampaignContentKind>();
  if (opened ? !rows.delete(id) : rows.has(id)) return;
  if (!opened) rows.set(id, kind);
  unread.set(campaignId, rows);
  tell();
}

/** The server answered with all rows of these kinds: others are gone */
export function noteRows(campaignId: string, kinds: readonly CampaignContentKind[], ids: ReadonlySet<string>): void {
  const rows = unread.get(campaignId);
  if (!rows) return;
  const gone = [...rows].filter(([id, kind]) => kinds.includes(kind) && !ids.has(id));
  for (const [id] of gone) rows.delete(id);
  if (gone.length > 0) tell();
}

/** Whether rows of these kinds are there that this page can't open */
export function hasUnreadRows(kinds: readonly CampaignContentKind[]): boolean {
  const rows = pageCampaign === null ? undefined : unread.get(pageCampaign);
  return !!rows && [...rows.values()].some((kind) => kinds.includes(kind));
}

/** Calls `arrived` when the member holds a key they did not have before: one that was missing, or a new version */
export function onKeysArrived(arrived: (campaignId: string) => void): () => void {
  const held = () => (pageCampaign === null ? undefined : found.get(pageCampaign));
  let [campaign, before] = [pageCampaign, held()];
  return onMissingKeys(() => {
    const now = held();
    const came = campaign === pageCampaign && before && now && CAMPAIGN_KEY_KINDS.some((kind) => now[kind].version !== null && now[kind].version !== before?.[kind].version);
    [campaign, before] = [pageCampaign, now];
    if (came && campaign !== null) arrived(campaign);
  });
}

export function onMissingKeys(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
