/**
 * Fight reports in the browser (plan 20261215_plan_session_one_feedback.md,
 * S1b): DM browsers write the report of the fight that just ended, and the
 * history reads the reports and, for DM roles, fills in the ones missing.
 */
import { useCallback, useEffect, useState } from 'react';
import type { Identity } from '../../lib/crypto/identity';
import type { CampaignKeys } from '../../lib/campaign/keys';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { loadPastFights, type PastFight, type PastLoot } from '../../lib/encounters/pastFights';
import { showToast } from '../../lib/ui/toast';
import { hasReport, loadReports, storeReport, type OpenReport } from '../../lib/encounters/reports';

/** A fight that ended, was changed or deleted, confirmations and its loot; reports are campaign content */
const HISTORY_TABLES = ['campaign_encounters', 'campaign_encounter_bookings', 'campaign_encounter_loot', 'campaign_content'] as const;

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

/** Fights whose report has no place: said once per page and tried again on the next one */
const blocked = new Set<string>();

/** Stores the report and remembers what came of it */
async function writeReport(campaignId: string, encounterId: string, keys: CampaignKeys, identity: Identity, blockedText: string): Promise<void> {
  if (blocked.has(encounterId)) return;
  const outcome = await storeReport(campaignId, encounterId, keys, identity);
  // Another device writes it, or this one once the key is there
  if (outcome === 'incomplete') return;
  if (outcome !== 'blocked') return mark(encounterId, outcome === 'no-events' ? EMPTY_PREFIX : MARK_PREFIX);
  if (!blocked.has(encounterId)) showToast(blockedText, 'danger');
  blocked.add(encounterId);
}

/** DM roles: writes the report of the fight that ended last, once per device */
export function useReportWriter(campaignId: string, keys: CampaignKeys | null, identity: Identity, encounterId: string | null, enabled: boolean, blockedText: string): void {
  useEffect(() => {
    if (!keys || !encounterId || !enabled || marked(encounterId) || marked(encounterId, EMPTY_PREFIX)) return;
    // Another device or DM role may have written it long ago
    const write = async () => ((await hasReport(campaignId, encounterId)) ? mark(encounterId) : writeReport(campaignId, encounterId, keys, identity, blockedText));
    write().catch((err: unknown) => console.error('[encounters] Storing the fight report failed:', err));
  }, [campaignId, keys, identity, encounterId, enabled, blockedText]);
}

export interface FightHistory {
  fights: PastFight[];
  reports: ReadonlyMap<string, OpenReport>;
  /** DM roles: fights somebody hasn't taken over yet */
  unconfirmed: ReadonlySet<string>;
  /** DM roles: fights whose loot was handed out or skipped */
  loot: ReadonlyMap<string, PastLoot>;
}

/** The ended fights and their reports; DM roles write missing reports from the events still stored */
export function useFightHistory(campaignId: string, keys: CampaignKeys | null, identity: Identity, backfill: boolean, blockedText = '') {
  const [history, setHistory] = useState<FightHistory | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, HISTORY_TABLES, reload, { throttleMs: 1000 });
  useEffect(() => {
    if (!keys) return;
    let active = true;
    void (async () => {
      const [past, reports] = await Promise.all([loadPastFights(campaignId), loadReports(campaignId, keys, identity)]);
      if (!active) return;
      const { fights } = past;
      const unconfirmed = new Set(past.unconfirmed);
      const loot = new Map(past.loot.map((item) => [item.id, item]));
      setHistory({ fights, reports, unconfirmed, loot });
      setFailed(false);
      if (!backfill) return;
      // A report written here once may have been pruned since (history option): the
      // server's list decides, only fights without events are skipped for good
      const missing = fights.filter((fight) => !reports.has(fight.id) && !marked(fight.id, EMPTY_PREFIX) && !blocked.has(fight.id));
      if (missing.length === 0) return;
      // One after the other: every report loads the fight's events first
      for (const fight of missing) {
        // One that fails leaves the history as it is and the others their turn
        await writeReport(campaignId, fight.id, keys, identity, blockedText).catch((err: unknown) => console.error('[encounters] Storing the fight report failed:', err));
        if (!active) return;
      }
      const filled = await loadReports(campaignId, keys, identity);
      if (active) setHistory({ fights, reports: filled, unconfirmed, loot });
    })().catch((err: unknown) => {
      console.error('[encounters] Loading the fight history failed:', err);
      if (active) setFailed(true);
    });
    return () => {
      active = false;
    };
  }, [campaignId, keys, identity, backfill, blockedText, run]);
  return { history, failed, reload };
}
