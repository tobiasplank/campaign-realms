/**
 * Page-local events between islands. The key status island announces new or
 * rotated campaign keys, so islands that could not decrypt yet try again.
 */
export const CAMPAIGN_KEYS_CHANGED_EVENT = 'realm:campaign-keys-changed';

export function notifyCampaignKeysChanged(campaignId: string): void {
  window.dispatchEvent(new CustomEvent(CAMPAIGN_KEYS_CHANGED_EVENT, { detail: { campaignId } }));
}

/** Calls `handler` when keys of `campaignId` changed; returns the cleanup. */
export function onCampaignKeysChanged(campaignId: string, handler: () => void): () => void {
  const listener = (event: Event) => {
    if ((event as CustomEvent<{ campaignId: string }>).detail?.campaignId === campaignId) handler();
  };
  window.addEventListener(CAMPAIGN_KEYS_CHANGED_EVENT, listener);
  return () => window.removeEventListener(CAMPAIGN_KEYS_CHANGED_EVENT, listener);
}
