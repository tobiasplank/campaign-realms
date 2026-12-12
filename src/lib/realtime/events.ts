/**
 * Page-local events between islands. The key status island announces new or
 * rotated campaign keys, so islands that could not decrypt yet try again;
 * an unlocked identity lets islands that waited for it start.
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

export const IDENTITY_UNLOCKED_EVENT = 'realm:identity-unlocked';

/** Announces that the user's keys were unlocked (or created) in this tab */
export function notifyIdentityUnlocked(): void {
  window.dispatchEvent(new CustomEvent(IDENTITY_UNLOCKED_EVENT));
}

/** Calls `handler` when another island unlocked the keys; returns the cleanup. */
export function onIdentityUnlocked(handler: () => void): () => void {
  window.addEventListener(IDENTITY_UNLOCKED_EVENT, handler);
  return () => window.removeEventListener(IDENTITY_UNLOCKED_EVENT, handler);
}
