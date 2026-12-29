/**
 * The hit points everyone sees of a player character while its owner's
 * browser hasn't booked the newest changes yet (feedback of 2026-12-29: a
 * corrected death stayed on every screen until the player's page answered).
 * The last report and the changes since give the values by the same rules the
 * owner's browser books them with (`pcTrack`), so its report later says the
 * same. Only for showing: the sheet itself is stored
 * by its owner alone, and the rules of the fight go on by the report
 * (`canMove`), because every reader applies the events by it.
 */
import { EXHAUSTION_MAX } from '../play/conditions';
import { emptyPlayState, type PlayLimits } from '../play/state';
import type { PcHitPoints } from './events';
import { pcHitPoints, pcTrack, trackFields, withTrackFields } from './pcTrack';
import type { LoadedEncounter } from './client';
import { stateOf } from './openedFights';
import type { EncounterState, PcEffect, PcReport } from './stateTypes';

/** Hit points need no more of a sheet than their maximum */
const limitsOf = (maxHp: number): PlayLimits => ({ maxHp, conModifier: 0, slots: [], pact: null, hitDice: [], uses: [], freeCasts: [] });

/** A report as a play state; a death the saves don't explain is one by Exhaustion */
const stateOfReport = ({ hp, hpMax, temp, dead, conditions, deathSaves }: PcHitPoints) =>
  withTrackFields(emptyPlayState(), { damage: hpMax - hp, tempHp: temp, tempMax: temp, deathSaves, conditions, exhaustion: dead && deathSaves.failures < 3 ? EXHAUSTION_MAX : 0 });

/** Null when nothing is open, or when it can't be told: the last report counts then */
function shownHitPoints(reports: readonly PcReport[], effects: readonly PcEffect[]): PcHitPoints | null {
  const last = reports.at(-1);
  if (!last) return null;
  const open = effects.filter((effect) => effect.rev > last.applied);
  if (open.length === 0) return null;
  // A change corrected or taken back after it was booked: from the report before it on
  const first = Math.min(...open.map((effect) => effect.born));
  const base = reports.findLast((report) => report.applied < first);
  if (!base) return null;
  const limits = limitsOf(last.pc.hpMax);
  const start = stateOfReport(base.pc);
  return pcHitPoints(withTrackFields(start, pcTrack(start, limits, trackFields(start), base.applied, effects, [])), limits);
}

const shown = new WeakMap<EncounterState, EncounterState>();

/** `stateOf` with what everyone sees of player characters. Who can't read every public event yet sees them as last reported */
export function shownState(loaded: Pick<LoadedEncounter, 'events' | 'authority' | 'lockedPublic'>): EncounterState {
  const state = stateOf(loaded);
  if (loaded.lockedPublic > 0) return state;
  const known = shown.get(state);
  if (known) return known;
  const now = new Map(state.combatants.flatMap((item) => {
    const pc = shownHitPoints(item.reports, state.pcEffects.filter((effect) => effect.pid === item.pid));
    return pc ? [[item.pid, pc] as const] : [];
  }));
  const result = now.size === 0 ? state : { ...state, combatants: state.combatants.map((item) => (now.has(item.pid) ? { ...item, pc: now.get(item.pid) ?? item.pc, booked: item.pc } : item)) };
  shown.set(state, result);
  return result;
}
