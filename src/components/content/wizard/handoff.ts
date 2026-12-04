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
