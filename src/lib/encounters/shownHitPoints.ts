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
import type { OwnChange } from '../play/encounterTrack';
import type { PcHitPoints } from './events';
import { ownChange, pcHitPoints, pcTrack, trackFields, withTrackFields } from './pcTrack';
import type { LoadedEncounter } from './client';
import { stateOf } from './openedFights';
import type { EncounterState, PcEffect, PcReport } from './stateTypes';

/** Hit points need no more of a sheet than their maximum */
const limitsOf = (maxHp: number): PlayLimits => ({ maxHp, conModifier: 0, slots: [], pact: null, hitDice: [], uses: [], freeCasts: [] });

/** A report as a play state; a death the saves don't explain is one by Exhaustion */
const stateOfReport = ({ hp, hpMax, temp, dead, conditions, deathSaves }: PcHitPoints, exhaustion = 0) =>
  withTrackFields(emptyPlayState(), { damage: hpMax - hp, tempHp: temp, tempMax: temp, deathSaves, conditions, exhaustion: dead && deathSaves.failures < 3 ? EXHAUSTION_MAX : Math.min(exhaustion, EXHAUSTION_MAX - 1) });

/** The values before everything a first report holds: known only where a single start leads to it, so never behind a blow that took all hit points */
function startOf({ pc, effects }: PcReport): PcReport | null {
  if (!effects || pc.hp === 0) return null;
  const limits = limitsOf(pc.hpMax);
  const starts = Array.from({ length: pc.hpMax + 1 }, (_, hp): PcReport => ({ applied: 0, pc: { ...pc, hp, temp: 0, dying: false, dead: false, conditions: [] }, effects: [] })).filter((start) => {
    const before = stateOfReport(start.pc);
    const { damage, tempHp } = pcTrack(before, limits, trackFields(before), 0, effects, []);
    return damage === pc.hpMax - pc.hp && tempHp === pc.temp;
  });
  return starts.length === 1 ? { ...starts[0], pc: { ...starts[0].pc, conditions: pc.conditions } } : null;
}

/** Undefined when nothing is open: the last report counts then. Null when nobody can tell before the owner's page answers */
function shownHitPoints(reports: readonly PcReport[], effects: readonly PcEffect[]): PcHitPoints | null | undefined {
  const last = reports.at(-1);
  if (!last) return undefined;
  const open = effects.filter((effect) => effect.rev > last.applied);
  if (open.length === 0) return undefined;
  // From the newest report on that holds nothing corrected or taken back since, or that would count on in it
  const at = reports.findLastIndex(({ applied }) => !effects.some((effect) => effect.born <= applied && effect.rev > applied));
  const base = at < 0 ? startOf(reports[0]) : reports[at];
  if (!base) return null;
  const start = stateOfReport(base.pc);
  // What the owner changed on the sheet since: what the reports hold beyond the changes booked then
  const own: OwnChange[] = [];
  const track = (counted: readonly PcEffect[], hpMax: number) => pcTrack(start, limitsOf(hpMax), trackFields(start), base.applied, counted, own);
  for (const [index, { applied, pc, effects: booked }] of reports.entries()) {
    // Several changes between two bookings count as one, as the owner's browser keeps them
    if (index <= at || !booked || reports[index + 1]?.applied === applied) continue;
    const expected = track(booked, pc.hpMax);
    const { chased, exhaustion } = expected;
    const change = ownChange(applied, { ...expected, tempMax: expected.tempHp }, { ...trackFields(stateOfReport(pc, exhaustion)), ...(chased ? { chased } : {}) });
    if (change) own.push(change);
  }
  return pcHitPoints(withTrackFields(start, track(effects, last.pc.hpMax)), limitsOf(last.pc.hpMax));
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
    return pc === undefined ? [] : [[item.pid, pc] as const];
  }));
  const result = now.size === 0 ? state : { ...state, combatants: state.combatants.map((item) => (now.has(item.pid) ? { ...item, pc: now.get(item.pid) ?? null, booked: item.pc } : item)) };
  shown.set(state, result);
  return result;
}
