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
 * once the play state is stored, the browser confirms them. Their marker goes
 * after that, and only while nothing a DM role handed over waits: it says what
 * is booked already, so no damage counts twice. A fight this browser lacks a key of is neither booked nor
 * reported nor confirmed: DM roles keep seeing its damage as open.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ensureCampaignKeys } from '../../lib/campaign/keys';
import type { Identity } from '../../lib/crypto/identity';
import type { LoadedEncounter, PausedFight, UnbookedFight } from '../../lib/encounters/client';
import { booksFor, confirmBooking, loadPausedEncounters, loadUnbookedEncounters, openFights } from '../../lib/encounters/pastFights';
import { appendEvents } from '../../lib/encounters/sending';
import { fightsToBook } from '../../lib/encounters/fightsToBook';
import { bookEncounterChanges, bookedThrough, sameHitPoints } from '../../lib/encounters/pcSync';
import { pcHitPoints } from '../../lib/encounters/pcTrack';
import { closedFights, withoutFights } from '../../lib/encounters/markers';
import { everOf, stateOf } from '../../lib/encounters/openedFights';
import { useRunningFight } from '../../lib/encounters/useRunningFight';
import type { CharacterPlayState, PlayLimits } from '../../lib/play/state';
import { showToast } from '../../lib/ui/toast';

const REPORT_DELAY_MS = 1500;
/** A report that fails is sent again, each time after twice the wait (up to 96 s) */
const REPORT_TRIES = 6;

export interface EncounterLinkTarget {
  campaignId: string;
  characterId: string;
  identity: Identity;
}

export interface EncounterLinkInput {
  /** Null outside a campaign: nothing is linked */
  link: EncounterLinkTarget | null;
  state: CharacterPlayState;
  update: (next: CharacterPlayState, repeated?: boolean, back?: boolean, booked?: boolean) => void;
  limits: PlayLimits;
  /** False while the play state can't be written here (or another page of the character stores it) */
  enabled: boolean;
  /** Every change of the play state is stored (`usePlayState`) */
  settled: boolean;
  /** Toast after booking */
  bookedText: string;
}

/** Whether the character fights in the running encounter; null until the fight is loaded */
export function useEncounterLink({ link, state, update, limits, enabled: writable, settled, bookedText }: EncounterLinkInput): boolean | null {
  const campaignId = link?.campaignId ?? null;
  const characterId = link?.characterId ?? '';
  const identity = link?.identity ?? null;
  const watching = link !== null;
  const enabled = writable && watching;
  const [fights, setFights] = useState<{ loaded: LoadedEncounter; paused: PausedFight[]; unbooked: UnbookedFight[] } | null>(null);
  const loaded = fights?.loaded ?? null;
  const { loaded: current, failed, reload } = useRunningFight(campaignId, identity);
  const reporting = useRef(false);
  const [tries, setTries] = useState(0);
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    if (!campaignId || !identity || !current) return;
    let active = true;
    // Only the page that books needs the events of paused fights and of ended ones the character hasn't taken over
    (async (result: LoadedEncounter) => {
      if (!enabled) return { loaded: result, paused: [], unbooked: [] };
      const own = result.unbooked.filter((item) => item.characterId === characterId);
      const [paused, unbooked] = await Promise.all([loadPausedEncounters(campaignId, result.paused, identity), loadUnbookedEncounters(campaignId, own, identity)]);
      return { loaded: result, paused, unbooked };
    })(current)
      .then((result) => active && setFights(result))
      .catch((err) => console.error('[encounters] Loading the fights to take over failed:', err));
    return () => {
      active = false;
    };
  }, [campaignId, characterId, identity, enabled, current]);

  const derived = useMemo(() => (loaded?.encounter ? stateOf(loaded) : null), [loaded]);
  const fighting = !!derived && !derived.ended && derived.combatants.some((item) => item.characterId === characterId);

  // Book what DM roles changed
  useEffect(() => {
    if (!enabled || !fights) return;
    let next = latest.current;
    let booked = 0;
    for (const fight of fightsToBook(characterId, fights)) {
      const result = bookEncounterChanges(next, limits, fight.id, fight.loaded.events, fight.loaded.authority, characterId);
      next = result.state;
      booked += result.booked;
    }
    if (next !== latest.current) update(next, false, false, true);
    if (booked > 0) showToast(bookedText);
  }, [fights, limits, characterId, enabled, update, bookedText]);

  // Markers of fights that are over go. A fight handed over is no longer among the open ones, so its request is
  // on the server by now: asked after the fights were loaded, the answer has it, unless this browser took it over
  useEffect(() => {
    if (!enabled || !settled || !fights) return;
    const closed = closedFights(latest.current, openFights(fights.loaded));
    if (closed.length === 0) return;
    let active = true;
    import('../../lib/play/requests')
      .then(({ fetchPlayRequests }) => fetchPlayRequests(characterId))
      .then((requests) => {
        if (!active || requests.some((item) => item.kind === 'change')) return;
        const next = withoutFights(latest.current, closed);
        if (next !== latest.current) update(next, false, false, true);
      })
      .catch((err) => console.error('[encounters] Checking for handed over fights failed:', err));
    return () => {
      active = false;
    };
  }, [fights, settled, enabled, characterId, update]);

  // Ended fights in the stored play state are confirmed, so DM roles may delete them
  const confirmed = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled || !settled || !fights || !campaignId) return;
    for (const { loaded: fight, ...item } of fights.unbooked) {
      if (!booksFor(fight, characterId)) continue;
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
    // On an old state nothing is reported; the next load brings a new one and asks again
    if (!enabled || failed || !loaded?.encounter || !derived || !campaignId || !identity) return;
    const encounter = loaded.encounter;
    // A report from a part of the fight would take damage as booked that nobody booked
    if (derived.ended || !booksFor(loaded, characterId)) return;
    const own = derived.combatants.filter((item) => item.characterId === characterId);
    const snapshot = pcHitPoints(state, limits);
    const stale = own.filter((item) => !sameHitPoints(item.pc, snapshot) || item.awaiting || item.pendingHp > 0 || item.setPending !== null);
    // Taken out of the fight: says once how far it is booked, so nothing counts again when the play state loses its marker
    if (own.length === 0) stale.push(...everOf(derived, characterId).slice(-1).filter((item) => item.reported < bookedThrough(state, encounter.id)));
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
        .then(() => {
          setTries(0);
          return reload();
        })
        .catch((err) => {
          console.error('[encounters] Reporting hit points failed:', err);
          setTries((count) => count + 1);
        })
        .finally(() => {
          reporting.current = false;
        });
    }, REPORT_DELAY_MS * 2 ** Math.min(tries, REPORT_TRIES));
    return () => window.clearTimeout(timer);
  }, [state, loaded, failed, derived, limits, characterId, enabled, campaignId, identity, reload, tries]);

  return fights || failed ? fighting : null;
}
