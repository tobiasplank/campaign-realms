/**
 * The result of an ended fight for one player character (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the values now
 * and after the fight, as a DM role sees them before handing them over, and
 * the change of the play state that carries them. Pure; the values come from
 * the same booking the owner's browser would do, so both agree.
 */
import type { ToggleCondition } from '../play/conditions';
import { playPatch, type PlayRequestBody } from '../play/requests';
import { currentHp, setTempHp, type CharacterPlayState, type PlayLimits } from '../play/state';
import { settledFight } from './markers';
import { bookEncounterChanges } from './pcSync';
import { withTrackFields } from './pcTrack';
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
  return { now: valuesOf(state, limits), after: valuesOf(booked, limits), hpMax: limits.maxHp };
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

/**
 * The play request that sets the final values. It also marks the fight as
 * booked to its end (`lastSeq`), so an owner's browser that loaded the fight
 * before the hand-over books nothing on top.
 */
export function resultRequest(state: CharacterPlayState, limits: PlayLimits, encounterId: string, lastSeq: number, values: ResultValues, at: number): PlayRequestBody {
  const temp = setTempHp(state, values.temp);
  // Hit points above 0 end the death saves, as every other way back up does
  const down = values.hp === 0;
  const next = withTrackFields(state, {
    damage: limits.maxHp - Math.min(limits.maxHp, Math.max(0, values.hp)),
    tempHp: temp.tempHp,
    tempMax: temp.tempMax,
    deathSaves: down ? { successes: values.successes, failures: values.failures } : { successes: 0, failures: 0 },
    conditions: values.conditions,
    exhaustion: values.exhaustion,
  });
  const { patch, merge } = playPatch(state, settledFight(next, encounterId, lastSeq));
  // The final values always travel, also those that equal the state the DM role saw
  const { damage, tempHp, tempMax, deathSaves } = next;
  return { kind: 'change', patch: { ...patch, damage, tempHp, tempMax, deathSaves }, ...(Object.keys(merge).length > 0 ? { merge } : {}), at, fight: encounterId };
}
