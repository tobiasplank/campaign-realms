/**
 * Fight reports in the browser (plan 20261215_plan_session_one_feedback.md,
 * S1b): DM browsers write the report of the fight that just ended, and the
 * history reads the reports and, for DM roles, fills in the ones missing.
 */
import { useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { loadPastFights, type PastFight } from '../../lib/encounters/client';
import type { EncounterReport } from '../../lib/encounters/report';
import { loadReports, storeReport } from '../../lib/encounters/reports';

/** The report of this fight was written from this device */
const MARK_PREFIX = 'realm:encounter-report:';
/** This fight's events are gone: no report can be built any more */
const EMPTY_PREFIX = 'realm:encounter-report-empty:';

function marked(encounterId: string, prefix = MARK_PREFIX): boolean {
  try {
    return window.localStorage.getItem(prefix + encounterId) === '1';
  } catch {
    return false;
  }
}

function mark(encounterId: string, prefix = MARK_PREFIX): void {
  try {
    window.localStorage.setItem(prefix + encounterId, '1');
  } catch {
    // Storage unavailable: the next page asks the server again, which answers with a conflict
  }
}

/** DM roles: writes the report of the fight that ended last, once per device */
export function useReportWriter(campaignId: string, keys: CampaignKeys | null, identity: Identity, encounterId: string | null, enabled: boolean): void {
  useEffect(() => {
    if (!keys || !encounterId || !enabled || marked(encounterId)) return;
    storeReport(campaignId, encounterId, keys, identity)
      .then(() => mark(encounterId))
      .catch((err: unknown) => console.error('[encounters] Storing the fight report failed:', err));
  }, [campaignId, keys, identity, encounterId, enabled]);
}

export interface FightHistory {
  fights: PastFight[];
  reports: ReadonlyMap<string, EncounterReport>;
}

/** The ended fights and their reports; DM roles write missing reports from the events still stored */
export function useFightHistory(campaignId: string, keys: CampaignKeys | null, identity: Identity, backfill: boolean) {
  const [history, setHistory] = useState<FightHistory | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!keys) return;
    let active = true;
    void (async () => {
      const [fights, reports] = await Promise.all([loadPastFights(campaignId), loadReports(campaignId, keys, identity)]);
      if (!active) return;
      setHistory({ fights, reports });
      if (!backfill) return;
      // A report written here once may have been pruned since (history option): the
      // server's list decides, only fights without events are skipped for good
      const missing = fights.filter((fight) => !reports.has(fight.id) && !marked(fight.id, EMPTY_PREFIX));
      if (missing.length === 0) return;
      // One after the other: every report loads the fight's events first
      for (const fight of missing) {
        const outcome = await storeReport(campaignId, fight.id, keys, identity);
        mark(fight.id, outcome === 'no-events' ? EMPTY_PREFIX : MARK_PREFIX);
        if (!active) return;
      }
      const filled = await loadReports(campaignId, keys, identity);
      if (active) setHistory({ fights, reports: filled });
    })().catch((err: unknown) => {
      console.error('[encounters] Loading the fight history failed:', err);
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, backfill]);
  return { history, failed };
}
