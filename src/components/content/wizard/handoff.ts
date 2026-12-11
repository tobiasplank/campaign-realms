/**
 * Hands the content to edit from the content area to the edit wizard
 * without putting its UUID into the URL (AGENTS.md: browser URLs never show
 * UUIDs). sessionStorage stays in this tab and is cleared with it.
 */
const KEY = 'campaign-realms.content-edit';

export interface EditTarget {
  campaignId: string;
  contentId: string;
}

export function setEditTarget(target: EditTarget): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(target));
  } catch {
    // Without storage the edit page shows "choose the content in the content area"
  }
}

export function getEditTarget(campaignId: string): string | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const target = value as Partial<EditTarget>;
    return target.campaignId === campaignId && typeof target.contentId === 'string' ? target.contentId : null;
  } catch {
    return null;
  }
}

export function clearEditTarget(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear
  }
}

// ---------------------------------------------------------------------------
// Draft while creating a referenced entry (phase F7)
// ---------------------------------------------------------------------------

const DRAFT_KEY = 'campaign-realms.content-draft';

/**
 * An unsaved draft, kept while the DM creates an entry it references (an
 * item for a stat block's gear) in another wizard. The other wizard
 * returns with `created=<content id>`; `field` names where the new entry
 * goes.
 */
export interface StashedDraft<T> {
  campaignId: string;
  /** Edit mode: the content being edited (saving the other wizard clears the edit target) */
  contentId: string | null;
  data: T;
  step: string;
  field: 'creature.gear' | 'commoner.gear';
}

export function stashDraft<T>(draft: StashedDraft<T>): boolean {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    return true;
  } catch {
    return false;
  }
}

/** The stashed draft of the campaign, once; null without one */
export function takeStashedDraft<T>(campaignId: string): StashedDraft<T> | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? 'null');
    sessionStorage.removeItem(DRAFT_KEY);
    if (typeof value !== 'object' || value === null) return null;
    const draft = value as Partial<StashedDraft<T>>;
    if (draft.campaignId !== campaignId || typeof draft.step !== 'string' || (draft.field !== 'creature.gear' && draft.field !== 'commoner.gear') || !draft.data) return null;
    return draft as StashedDraft<T>;
  } catch {
    return null;
  }
}
