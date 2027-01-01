/**
 * Confirms what members signed who delete their account (plan
 * documentation/20261225_plan_account_deletion.md, section 9): the browser of
 * a DM checks the signatures itself and signs that they were right, before
 * the keys to check them are gone after 30 days. Renders nothing.
 */
import { confirmationsFor, fetchConfirmations, sendConfirmations } from '../../../lib/closing/confirm';
import { useDmAutomat } from './useDmAutomat';

/** The server checks once an hour too, so asking more often finds nothing new */
const ASK_MS = 3_600_000;
const TABLES = [] as const;

/** Whether this tab has not asked for an hour; notes that it does now */
function due(campaignId: string): boolean {
  const key = `realm-former-rows:${campaignId}`;
  try {
    if (Date.now() - Number(sessionStorage.getItem(key)) < ASK_MS) return false;
    sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // Storage blocked: asks on every page
  }
  return true;
}

export default function FormerAutomat({ userId, campaignId }: { userId: string; campaignId: string }) {
  useDmAutomat(userId, campaignId, TABLES, async (_keys, identity) => {
    if (!due(campaignId)) return;
    try {
      // What this browser finds wrong stays open; a round without anything to send ends it
      for (;;) {
        const answers = await confirmationsFor(await fetchConfirmations(campaignId), identity.signingKeys);
        if (answers.length === 0 || (await sendConfirmations(campaignId, answers)) === 0) return;
      }
    } catch (err) {
      console.error('[closing] Confirming what former members signed failed:', err);
    }
  });
  return null;
}
