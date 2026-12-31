/**
 * What a run of a DM's browser that brings links or ties in line found settled,
 * so the next page opens nothing to learn it again (reconcileLinks.ts,
 * reconcileTies.ts).
 */

/** The outline shows no change of a link itself, so what another browser left half done is found by looking again now and then */
const SETTLED_MS = 600_000;

/** Digest of the state the last run of this tab found in order, so the next page opens no entry to learn it again */
export const settledStates = (what: string) => ({
  matches(campaignId: string, digest: string): boolean {
    try {
      const [stored, at] = (sessionStorage.getItem(`campaign-realms.${what}.${campaignId}`) ?? '').split(' ');
      return stored === digest && Date.now() - Number(at) < SETTLED_MS;
    } catch {
      // sessionStorage can be blocked (privacy settings): then every page looks
      return false;
    }
  },
  /** null: something changed, so the state seen before counts no longer, even if it returns */
  set(campaignId: string, digest: string | null): void {
    try {
      if (digest) sessionStorage.setItem(`campaign-realms.${what}.${campaignId}`, `${digest} ${Date.now()}`);
      else sessionStorage.removeItem(`campaign-realms.${what}.${campaignId}`);
    } catch {
      // As above
    }
  },
});

export async function digestOf(text: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}
