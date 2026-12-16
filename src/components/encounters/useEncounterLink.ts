/**
 * Links a character's play state to the campaign's running encounter
 * (phase P6b), in the owner's browser: changes DM roles make to the
 * character's hit points are booked into the play state (derived again from
 * the fight's track on every change, S4), and the
 * character's hit points are reported back to the encounter whenever they
 * differ from the last report (also after changes on the sheet itself).
 * Every page of the character watches the encounter and says whether the
 * character fights (S2: the sheet's cards then act through the fight); only
 * the page that stores books and reports.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import { appendEvents, loadRunningEncounter, type LoadedEncounter } from '../../lib/encounters/client';
import { bookEncounterChanges, bookedThrough, pcHitPoints, sameHitPoints } from '../../lib/encounters/pcSync';
import { deriveState } from '../../lib/encounters/state';
import type { CharacterPlayState, PlayLimits } from '../../lib/play/state';
import { useRealtime } from '../../lib/realtime/useRealtime';
import { showToast } from '../../lib/ui/toast';

const LINK_TABLES = ['campaign_encounters', 'campaign_encounter_events'] as const;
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
  /** Toast after booking */
  bookedText: string;
}

/** Whether the character fights in the running encounter */
export function useEncounterLink({ link, state, update, limits, enabled: writable, bookedText }: EncounterLinkInput): boolean {
  const campaignId = link?.campaignId ?? null;
  const characterId = link?.characterId ?? '';
  const identity = link?.identity ?? null;
  const watching = link !== null;
  const enabled = writable && watching;
  const [loaded, setLoaded] = useState<LoadedEncounter | null>(null);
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
      .then((result) => active && setLoaded(result))
      .catch((err) => console.error('[encounters] Loading the running encounter failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, identity, watching, run]);

  const derived = useMemo(() => (loaded?.encounter ? deriveState(loaded.events, loaded.authority) : null), [loaded]);
  const fighting = !!derived && !derived.ended && derived.combatants.some((item) => item.characterId === characterId);

  // Book what DM roles changed
  useEffect(() => {
    if (!enabled || !loaded?.encounter) return;
    const result = bookEncounterChanges(latest.current, limits, loaded.encounter.id, loaded.events, loaded.authority, characterId);
    if (result.booked > 0) {
      update(result.state);
      showToast(bookedText);
    }
  }, [loaded, limits, characterId, enabled, update, bookedText]);

  // Report the hit points when they differ from the encounter's last report
  useEffect(() => {
    if (!enabled || !loaded?.encounter || !derived || !campaignId || !identity) return;
    const encounter = loaded.encounter;
    if (derived.ended) return;
    const own = derived.combatants.filter((item) => item.characterId === characterId);
    const snapshot = pcHitPoints(state, limits);
    const stale = own.filter((item) => !sameHitPoints(item.pc, snapshot) || item.pendingHp > 0 || item.setPending !== null);
    if (stale.length === 0) return;
    // Open changes are booked first; the report follows the booked state
    const unbooked = bookEncounterChanges(state, limits, encounter.id, loaded.events, loaded.authority, characterId).booked > 0;
    if (unbooked) return;
    // The report says what it booked, so a DM role's set it hasn't booked yet keeps showing (S4)
    const applied = bookedThrough(state, encounter.id);
    const timer = window.setTimeout(() => {
      if (reporting.current) return;
      reporting.current = true;
      void ensureCampaignKeys(campaignId, identity)
        .then((keys) => appendEvents(campaignId, encounter.id, keys, stale.map((item) => ({ scope: 'all' as const, event: { t: 'pcstate' as const, pid: item.pid, applied, ...snapshot } }))))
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
