/**
 * The secret that only the open tabs hold while the member does not stay
 * signed in (identitySession.ts seals the stored keys with it). Every page
 * answers a new tab that asks for it (BaseDocument.astro), also one that needs
 * no keys itself. Small on purpose, and without imports.
 */
export const TAB_SECRET_KEY = 'campaign-realms.tab-secret';
/** Shared with the messages of identitySession.ts */
export const IDENTITY_CHANNEL = 'campaign-realms.identity';

export function readTabSecret(): string | null {
  try {
    return sessionStorage.getItem(TAB_SECRET_KEY);
  } catch {
    return null;
  }
}

export function answerNewTabs(): void {
  if (typeof BroadcastChannel === 'undefined' || document.documentElement.dataset.account === undefined) return;
  const channel = new BroadcastChannel(IDENTITY_CHANNEL);
  channel.onmessage = (event: MessageEvent<{ type?: unknown } | null>) => {
    const secret = event.data?.type === 'ask' ? readTabSecret() : null;
    if (secret) channel.postMessage({ type: 'secret', secret });
  };
}
