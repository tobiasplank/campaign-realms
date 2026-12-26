/**
 * The result of an ended fight for one player character (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the values now
 * and after the fight, as a DM role sees them before handing them over, and
 * the change of the play state that carries them. Pure; the values come from
 * the same booking the owner's browser would do, so both agree.
 */
import type { ToggleCondition } from '../play/conditions';
import type { TrackFields } from '../play/encounterTrack';
import type { PlayRequestBody } from '../play/requests';
import { currentHp, emptyPlayState, setTempHp, type CharacterPlayState, type PlayLimits } from '../play/state';
import { bookedThrough, bookEncounterChanges } from './pcSync';
import { sameTrackFields, trackFields } from './pcTrack';
import type { EncounterEvent } from './events';
import type { Authority } from './state';

/** The values a fight changes, as people read them */
export interface ResultValues {
  hp: number;
  temp: number;
  conditions: ToggleCondition[];
  successes: number;
  failures: number;
  exhaustion: number;
}

export interface FightResult {
  now: ResultValues;
  after: ResultValues;
  hpMax: number;
  /** The same two as the play state keeps them, and the fight's last event booked in the first */
  from: TrackFields;
  fought: TrackFields;
  booked: number;
}

const valuesOf = (state: CharacterPlayState, limits: PlayLimits): ResultValues => ({
  hp: currentHp(state, limits),
  temp: state.tempHp,
  conditions: [...(state.conditions ?? [])],
  successes: state.deathSaves.successes,
  failures: state.deathSaves.failures,
  exhaustion: state.exhaustion ?? 0,
});

/** What the fight still changes for the character */
export function fightResult(state: CharacterPlayState, limits: PlayLimits, encounterId: string, events: readonly EncounterEvent[], authority: Authority, characterId: string): FightResult {
  const booked = bookEncounterChanges(state, limits, encounterId, events, authority, characterId).state;
  return { now: valuesOf(state, limits), after: valuesOf(booked, limits), hpMax: limits.maxHp, from: trackFields(state), fought: trackFields(booked), booked: bookedThrough(state, encounterId) };
}

/** The values that differ, in the order they are shown */
export const RESULT_FIELDS = ['hp', 'temp', 'conditions', 'deathSaves', 'exhaustion'] as const;
export type ResultField = (typeof RESULT_FIELDS)[number];

export function changedFields({ now, after }: Pick<FightResult, 'now' | 'after'>): ResultField[] {
  const same: Record<ResultField, boolean> = {
    hp: now.hp === after.hp,
    temp: now.temp === after.temp,
    conditions: [...now.conditions].sort().join() === [...after.conditions].sort().join(),
    deathSaves: now.successes === after.successes && now.failures === after.failures,
    exhaustion: now.exhaustion === after.exhaustion,
  };
  return RESULT_FIELDS.filter((field) => !same[field]);
}

/** Whether a sheet read again still says what the DM role saw */
export const sameResult = (a: FightResult, b: FightResult): boolean => a.booked === b.booked && a.hpMax === b.hpMax && sameTrackFields(a.from, b.from) && sameTrackFields(a.fought, b.fought);

/**
 * The play request that hands the values over. It names what they were read
 * from and marks the fight as booked to its end (`lastSeq`), so an owner's
 * browser books nothing on top and keeps what changed since (`takeOver`).
 */
export function resultRequest(result: FightResult, encounterId: string, lastSeq: number, values: ResultValues, at: number): PlayRequestBody {
  const { from, fought, booked, hpMax } = result;
  const { tempHp, tempMax } = setTempHp({ ...emptyPlayState(), tempHp: fought.tempHp, tempMax: fought.tempMax }, values.temp);
  // Levels a pursuit gave go with a rest; lowered ones can't be more than there are
  const chased = Math.min(fought.chased ?? 0, values.exhaustion);
  const to: TrackFields = {
    damage: hpMax - Math.min(hpMax, Math.max(0, values.hp)),
    tempHp,
    tempMax,
    // Hit points above 0 end the death saves, as every other way back up does
    deathSaves: values.hp === 0 ? { successes: values.successes, failures: values.failures } : { successes: 0, failures: 0 },
    conditions: [...values.conditions],
    exhaustion: values.exhaustion,
    ...(chased > 0 ? { chased } : {}),
  };
  return { kind: 'change', patch: {}, at, fight: encounterId, result: { from, fought, to, booked, seq: lastSeq } };
}
