/**
 * Opponents hidden until their first turn (plan
 * 20261215_plan_encounter_gui.md, G7; a switch of the prepared encounter).
 * They join without name and picture; both travel in their DM-only stats
 * entry, so players learn neither from the public events (`[EVT-4]`). When
 * the first turn of one starts, a DM browser sends `unveil`; players don't
 * see hidden opponents before (lobby, track, targets).
 */
import { campOf } from './prepared';
import type { JoinedCombatant, PublicEvent, StatsEntry } from './events';
import type { EncounterState } from './state';

/** Whether a combatant of the launch is hidden when the switch is on: monsters and NPCs among the opponents */
export const concealable = (item: Pick<JoinedCombatant, 'side' | 'kind'>): boolean => item.kind !== 'pc' && campOf(item.side) === 'foe';

/** The launch with its opponents hidden: name and picture move into their stats entries */
export function concealOpponents(combatants: readonly JoinedCombatant[], stats: readonly StatsEntry[]): { combatants: JoinedCombatant[]; stats: StatsEntry[] } {
  const hidden = new Map(combatants.filter(concealable).map((item) => [item.pid, item]));
  const joined = combatants.map((item) => {
    if (!hidden.has(item.pid)) return item;
    const { image: _image, ...rest } = item;
    return { ...rest, name: '', hidden: true as const };
  });
  const entries = stats.map((entry) => {
    const item = hidden.get(entry.pid);
    if (!item) return entry;
    hidden.delete(entry.pid);
    return { ...entry, name: item.name, ...(item.image ? { image: item.image } : {}) };
  });
  // Hidden combatants without values still need their name for DM roles
  for (const item of hidden.values()) entries.push({ pid: item.pid, ac: null, hpMax: null, initMod: 0, name: item.name, ...(item.image ? { image: item.image } : {}) });
  return { combatants: joined, stats: entries };
}

/** The unveil of a hidden combatant, from what DM roles know of it; null when it isn't hidden or its name is unknown */
export function unveilEvent(state: EncounterState, pid: string): PublicEvent | null {
  const item = state.combatants.find((candidate) => candidate.pid === pid);
  if (!item?.hidden || !item.name) return null;
  return { t: 'unveil', pid, name: item.name, ...(item.image ? { image: item.image } : {}) };
}

/** What players see: hidden opponents are left out (their turn is unveiled before it shows) */
export function playerView(state: EncounterState): EncounterState {
  if (!state.combatants.some((item) => item.hidden)) return state;
  const hidden = new Set(state.combatants.filter((item) => item.hidden).map((item) => item.pid));
  return { ...state, combatants: state.combatants.filter((item) => !item.hidden), acts: state.acts.filter((record) => !hidden.has(record.pid)), selfEffects: state.selfEffects.filter((record) => !hidden.has(record.pid)), rolls: state.rolls.filter((record) => record.pid === undefined || !hidden.has(record.pid)), conditionMarks: state.conditionMarks.filter((mark) => !hidden.has(mark.pid)), actionMarks: state.actionMarks.filter((mark) => !hidden.has(mark.pid)) };
}
