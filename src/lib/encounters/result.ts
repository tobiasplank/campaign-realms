/**
 * The result of an ended fight for one player character (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the values now
 * and after the fight, as a DM role sees them before handing them over, and
 * the request that carries the fight's changes to the owner's browser. Pure; the values come from
 * the same booking the owner's browser would do, so both agree.
 */
import type { ToggleCondition } from '../play/conditions';
import type { TrackFields } from '../play/encounterTrack';
import type { PlayRequestBody } from '../play/requests';
import { currentHp, emptyPlayState, setTempHp, type CharacterPlayState, type PlayLimits } from '../play/state';
import { bookedThrough, bookEffects, effectsOf } from './pcSync';
import { sameTrackFields, trackFields } from './pcTrack';
import type { EncounterEvent } from './events';
import { markerOf } from './markers';
import type { FightEffects } from './handedEffects';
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
  /** What the fight changed and the sheet may not have booked yet */
  open: FightEffects;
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
  const all = effectsOf(events, authority, characterId);
  const { state: after } = bookEffects(state, limits, encounterId, all);
  const marker = markerOf(state, encounterId);
  const booked = bookedThrough(state, encounterId);
  // The owner's browser may have booked more than this sheet says, never less: only what its track can still need goes along
  const from = marker?.track?.from ?? marker?.seq ?? all.reported;
  const open = { effects: all.effects.filter((effect) => effect.born > from || effect.rev > from), pauses: all.pauses.filter((seq) => seq > from), reported: Math.max(all.reported, booked) };
  return { now: valuesOf(state, limits), after: valuesOf(after, limits), hpMax: limits.maxHp, from: trackFields(state), fought: trackFields(after), booked, open };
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
 * The play request that hands the fight over: its changes, which the owner's
 * browser books on the sheet as it is then (`takeOver`), and the DM role's
 * own values only when it changed some.
 */
export function resultRequest(result: FightResult, encounterId: string, lastSeq: number, values: ResultValues, at: number): PlayRequestBody {
  const { after, fought, hpMax, open } = result;
  const body = { kind: 'change' as const, patch: {}, at, fight: encounterId };
  if (changedFields({ now: after, after: values }).length === 0) return { ...body, result: { ...open, seq: lastSeq } };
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
  return { ...body, result: { ...open, seq: lastSeq, edit: { fought, to } } };
}
