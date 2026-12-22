/**
 * Links a character's play state to the campaign's running encounter
 * (phase P6b), in the owner's browser: changes DM roles make to the
 * character's hit points are booked into the play state (derived again from
 * the fight's track on every change, S4), and the
 * character's hit points are reported back to the encounter whenever they
 * differ from the last report (also after changes on the sheet itself).
 * Every page of the character watches the encounter and says whether the
 * character fights (S2: the sheet's cards then act through the fight); only
 * the page that stores books and reports. Paused fights (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 4) are booked before
 * the running one, in the order they were paused, and never reported to.
 * Ended fights the character hasn't taken over yet (phase 3) are booked too;
 * once the play state is stored, the browser confirms them, and only then
 * their marker goes.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { appendEvents, confirmBooking, loadPausedEncounters, loadRunningEncounter, loadUnbookedEncounters, openFights, type LoadedEncounter, type PausedFight, type UnbookedFight } from '../../lib/encounters/client';
import { bookEncounterChanges, bookedThrough, pcHitPoints, sameHitPoints } from '../../lib/encounters/pcSync';
import { withoutClosedFights } from '../../lib/encounters/markers';
import { deriveState } from '../../lib/encounters/state';
import type { CharacterPlayState, PlayLimits } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { showToast } from '../../lib/ui/toast';

const LINK_TABLES = ['campaign_encounters', 'campaign_encounter_events', 'campaign_encounter_bookings'] as const;
const REPORT_DELAY_MS = 1500;

export interface EncounterLinkTarget {
  campaignId: string;
  characterId: string;
  identity: Identity;
}

export interface EncounterLinkInput {
  /** Null outside a campaign: nothing is linked */
  link: EncounterLinkTarget | null;
  state: CharacterPlayState;
  update: (next: CharacterPlayState) => void;
  limits: PlayLimits;
  /** False while the play state can't be written here (or another page of the character stores it) */
  enabled: boolean;
  /** Every change of the play state is stored (`usePlayState`) */
  settled: boolean;
  /** Toast after booking */
  bookedText: string;
}

/** Whether the character fights in the running encounter */
export function useEncounterLink({ link, state, update, limits, enabled: writable, settled, bookedText }: EncounterLinkInput): boolean {
  const campaignId = link?.campaignId ?? null;
  const characterId = link?.characterId ?? '';
  const identity = link?.identity ?? null;
  const watching = link !== null;
  const enabled = writable && watching;
  const [fights, setFights] = useState<{ loaded: LoadedEncounter; paused: PausedFight[]; unbooked: UnbookedFight[] } | null>(null);
  const loaded = fights?.loaded ?? null;
  const [run, setRun] = useState(0);
  const reporting = useRef(false);
  const latest = useRef(state);
  latest.current = state;

  const reload = useCallback(() => setRun((count) => count + 1), []);
  useRealtime(campaignId, LINK_TABLES, reload, { enabled: watching, throttleMs: 500 });

  useEffect(() => {
    if (!watching || !campaignId || !identity) return;
    let active = true;
    loadRunningEncounter(campaignId, identity)
      // Only the page that books needs the events of paused fights and of ended ones the character hasn't taken over
      .then(async (result) => {
        if (!enabled) return { loaded: result, paused: [], unbooked: [] };
        const own = result.unbooked.filter((item) => item.characterId === characterId);
        const [paused, unbooked] = await Promise.all([loadPausedEncounters(campaignId, result.paused, identity), loadUnbookedEncounters(campaignId, own, identity)]);
        return { loaded: result, paused, unbooked };
      })
      .then((result) => active && setFights(result))
      .catch((err) => console.error('[encounters] Loading the running encounter failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, characterId, identity, watching, enabled, run]);

  const derived = useMemo(() => (loaded?.encounter ? deriveState(loaded.events, loaded.authority) : null), [loaded]);
  const fighting = !!derived && !derived.ended && derived.combatants.some((item) => item.characterId === characterId);

  // Book what DM roles changed
  useEffect(() => {
    if (!enabled || !fights) return;
    const open = openFights(fights.loaded);
    // In the order they stopped: what happened first counts first
    const stopped = [...fights.paused.map((item) => ({ id: item.id, loaded: item.loaded, at: item.pausedAt })), ...fights.unbooked.map((item) => ({ id: item.id, loaded: item.loaded, at: item.endedAt }))];
    const due = [...stopped.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)), ...(fights.loaded.encounter ? [{ id: fights.loaded.encounter.id, loaded: fights.loaded }] : [])];
    let next = latest.current;
    let booked = 0;
    for (const fight of due) {
      const result = bookEncounterChanges(next, limits, fight.id, fight.loaded.events, fight.loaded.authority, characterId, open);
      next = result.state;
      booked += result.booked;
    }
    next = withoutClosedFights(next, open);
    if (next !== latest.current) update(next);
    if (booked > 0) showToast(bookedText);
  }, [fights, limits, characterId, enabled, update, bookedText]);

  // Ended fights in the stored play state are confirmed, so DM roles may delete them
  const confirmed = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled || !settled || !fights || !campaignId) return;
    for (const { loaded: fight, ...item } of fights.unbooked) {
      if (confirmed.current.has(item.id) || bookEncounterChanges(state, limits, item.id, fight.events, fight.authority, characterId).booked > 0) continue;
      confirmed.current.add(item.id);
      confirmBooking(campaignId, item)
        .then(reload)
        .catch((err) => {
          console.error('[encounters] Confirming the result of a fight failed:', err);
          // Tried again with the next signal
          confirmed.current.delete(item.id);
        });
    }
  }, [state, settled, fights, limits, characterId, enabled, campaignId, reload]);

  // Report the hit points when they differ from the encounter's last report
  useEffect(() => {
    if (!enabled || !loaded?.encounter || !derived || !campaignId || !identity) return;
    const encounter = loaded.encounter;
    if (derived.ended) return;
    const own = derived.combatants.filter((item) => item.characterId === characterId);
    const snapshot = pcHitPoints(state, limits);
    const stale = own.filter((item) => !sameHitPoints(item.pc, snapshot) || item.awaiting || item.pendingHp > 0 || item.setPending !== null);
    if (stale.length === 0) return;
    // Open changes are booked first; the report follows the booked state
    const unbooked = bookEncounterChanges(state, limits, encounter.id, loaded.events, loaded.authority, characterId).booked > 0;
    if (unbooked) return;
    // The report says what it booked, so a DM role's set it hasn't booked yet keeps showing (S4)
    // A play state that lost its marker goes on after its last report
    const applied = (item: (typeof own)[number]) => Math.max(bookedThrough(state, encounter.id), item.reported);
    const timer = window.setTimeout(() => {
      if (reporting.current) return;
      reporting.current = true;
      void ensureCampaignKeys(campaignId, identity)
        .then((keys) => appendEvents(campaignId, encounter.id, keys, stale.map((item) => ({ scope: 'all' as const, event: { t: 'pcstate' as const, pid: item.pid, applied: applied(item), ...snapshot } }))))
        .then(reload)
        .catch((err) => console.error('[encounters] Reporting hit points failed:', err))
        .finally(() => {
          reporting.current = false;
        });
    }, REPORT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [state, loaded, derived, limits, characterId, enabled, campaignId, identity, reload]);

  return fighting;
}
