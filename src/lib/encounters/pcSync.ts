/**
 * Books changes DM roles make to a player character in a running encounter
 * into its play state (phase P6b). Pure: the owner's browser calls it with
 * the decrypted events; the play state remembers the last booked event, so
 * each change counts once even with several tabs or a later visit.
 */
import { applyDamage, currentHp, heal, isDead, isDying, setTempHp, type CharacterPlayState, type PlayLimits } from '../play/state';
import type { EncounterEvent, PcHitPoints } from './events';
import { deriveState, type Authority } from './state';

export interface BookedChanges {
  state: CharacterPlayState;
  /** Changes booked this time */
  booked: number;
}

export function bookEncounterChanges(
  state: CharacterPlayState,
  limits: PlayLimits,
  encounterId: string,
  events: readonly EncounterEvent[],
  authority: Authority,
  characterId: string,
): BookedChanges {
  const derived = deriveState(events, authority);
  const accepted = new Set(derived.accepted);
  const pids = new Set(derived.combatants.filter((item) => item.characterId === characterId).map((item) => item.pid));
  const after = state.encounter?.id === encounterId ? state.encounter.seq : 0;
  let next = state;
  let booked = 0;
  let last = after;
  for (const entry of [...events].sort((a, b) => a.seq - b.seq)) {
    if (entry.seq <= after || entry.scope !== 'all' || !accepted.has(entry.seq)) continue;
    const event = entry.event;
    if (event.t !== 'pchp' || !pids.has(event.pid)) continue;
    if (event.change === 'damage') next = applyDamage(next, limits, event.amount, event.critical === true);
    else if (event.change === 'heal') next = heal(next, limits, event.amount);
    else next = setTempHp(next, event.amount);
    booked++;
    last = entry.seq;
  }
  return booked === 0 ? { state, booked } : { state: { ...next, encounter: { id: encounterId, seq: last } }, booked };
}

/** What the owner's browser reports to the encounter */
export function pcHitPoints(state: CharacterPlayState, limits: PlayLimits): PcHitPoints {
  return { hp: currentHp(state, limits), hpMax: limits.maxHp, temp: state.tempHp, dying: isDying(state, limits) && !isDead(state), dead: isDead(state) };
}

export const sameHitPoints = (a: PcHitPoints | null, b: PcHitPoints): boolean =>
  !!a && a.hp === b.hp && a.hpMax === b.hpMax && a.temp === b.temp && a.dying === b.dying && a.dead === b.dead;
