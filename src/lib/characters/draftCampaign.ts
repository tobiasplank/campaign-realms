/**
 * The campaign a character draft is built for (character creation wizard,
 * plan 20261203_plan_character_creation_wizard.md, section 9).
 *
 * A draft joins its campaign only when it is completed; until then the
 * campaign comes from `?campaign=` and the chosen parties live in the page.
 * Opened again later (for example from "My characters"), the draft lost both:
 * the wizard offered SRD content only, and campaign picks such as a homebrew
 * background showed up as "no longer available". This browser keeps the
 * campaign's public id and the chosen party ids per draft in localStorage.
 * Only ids are stored, never names; the server checks membership again
 * when the page loads with `?campaign=`.
 */
const KEY = (draftId: string) => `realm:draft-campaign:${draftId}`;
const PUBLIC_ID = /^[0-9a-hjkmnp-tv-z]{10}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MAX_PARTIES = 50;

export interface DraftCampaign {
  campaign: string;
  parties: string[];
}

/** Strict parser: null for anything but `{ campaign, parties }` with valid ids */
export function parseDraftCampaign(value: unknown): DraftCampaign | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes('campaign') || !keys.includes('parties')) return null;
  const { campaign, parties } = value as Record<string, unknown>;
  if (typeof campaign !== 'string' || !PUBLIC_ID.test(campaign)) return null;
  if (!Array.isArray(parties) || parties.length > MAX_PARTIES) return null;
  if (!parties.every((party): party is string => typeof party === 'string' && UUID.test(party))) return null;
  return { campaign, parties: [...new Set(parties)] };
}

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readDraftCampaign(draftId: string): DraftCampaign | null {
  const raw = storage()?.getItem(KEY(draftId));
  if (!raw) return null;
  try {
    return parseDraftCampaign(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function rememberDraftCampaign(draftId: string, value: DraftCampaign): void {
  const parsed = parseDraftCampaign(value);
  if (!parsed) return;
  try {
    storage()?.setItem(KEY(draftId), JSON.stringify(parsed));
  } catch (err) {
    console.warn('[characters] Remembering the draft campaign failed:', err);
  }
}

/** Once the character joined its campaign the note is no longer needed */
export function forgetDraftCampaign(draftId: string): void {
  try {
    storage()?.removeItem(KEY(draftId));
  } catch {
    // Storage blocked: nothing to forget
  }
}
