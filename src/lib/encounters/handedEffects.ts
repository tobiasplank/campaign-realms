/**
 * What a DM role hands over after a fight (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 3): the changes the
 * fight made to the character, not the values it ended with. The owner's
 * browser books them on the sheet as it is then (`handedOver.ts`), the same
 * way it books a fight it can read itself. Shape and strict parser only, so
 * the play requests don't bring the encounter rules with them.
 */
import { TOGGLE_CONDITIONS } from '../play/conditions';
import { parseTrackFields, type TrackFields } from '../play/encounterTrack';
import { hasOnly, isInt, isObject, isOneOf } from '../validate';
import type { OwnEffect } from './stateTypes';

/** The changes of one fight to one character, as they are booked */
export interface FightEffects {
  effects: OwnEffect[];
  /** Last event before each pause: what came to be until then is final */
  pauses: number[];
  /** Last event known to be booked; counts only for a play state without a marker of the fight */
  reported: number;
}

export interface HandedOver extends FightEffects {
  /** Last event of the fight */
  seq: number;
  /** Only when the DM role changed the values: what the fight made of the sheet it saw, and what it wants instead */
  edit?: { fought: TrackFields; to: TrackFields };
}

const SEQ_MAX = 1_000_000;
const HP_MAX = 9999;
/** More than fit into one sealed request (`handedPacking.ts`) */
export const EFFECTS_MAX = 3000;
const PAUSES_MAX = 1000;

const COMMON = ['seq', 'change', 'born', 'rev', 'voided', 'attack'];
const only = (value: Record<string, unknown>, keys: readonly string[]) => hasOnly(value, [...COMMON, ...keys]);

function parseEffect(value: unknown): OwnEffect | null {
  if (!isObject(value) || !isInt(value.seq, 1, SEQ_MAX) || !isInt(value.born, 1, SEQ_MAX) || !isInt(value.rev, 1, SEQ_MAX)) return null;
  if ((value.voided !== undefined && value.voided !== true) || (value.attack !== undefined && value.attack !== true)) return null;
  const common = { seq: value.seq, born: value.born, rev: value.rev, ...(value.voided ? { voided: true as const } : {}), ...(value.attack ? { attack: true as const } : {}) };
  switch (value.change) {
    case 'damage':
    case 'heal':
    case 'temp':
      return only(value, ['amount', 'critical']) && isInt(value.amount, 0, HP_MAX) && typeof value.critical === 'boolean' ? { ...common, change: value.change, amount: value.amount, critical: value.critical } : null;
    case 'condition':
      return only(value, ['condition', 'on']) && isOneOf(TOGGLE_CONDITIONS, value.condition) && typeof value.on === 'boolean' ? { ...common, change: 'condition', condition: value.condition, on: value.on } : null;
    case 'exhaustion':
      return only(value, ['chased']) && (value.chased === undefined || value.chased === true) ? { ...common, change: 'exhaustion', ...(value.chased ? { chased: true as const } : {}) } : null;
    case 'revive':
      return only(value, ['amount', 'lower']) && isInt(value.amount, 0, HP_MAX) && typeof value.lower === 'boolean' ? { ...common, change: 'revive', amount: value.amount, lower: value.lower } : null;
    case 'deathsave':
      return only(value, ['die']) && isInt(value.die, 1, 20) ? { ...common, change: 'deathsave', die: value.die } : null;
    case 'set': {
      if (!only(value, ['hp', 'temp', 'deathSaves', 'lower']) || !isInt(value.hp, 0, HP_MAX) || typeof value.lower !== 'boolean' || (value.temp !== undefined && !isInt(value.temp, 0, HP_MAX))) return null;
      const saves = value.deathSaves;
      if (saves !== undefined && (!isObject(saves) || !hasOnly(saves, ['successes', 'failures']))) return null;
      if (saves !== undefined && (!isInt(saves.successes, 0, 3) || !isInt(saves.failures, 0, 3))) return null;
      return { ...common, change: 'set', hp: value.hp, ...(value.temp !== undefined ? { temp: value.temp } : {}), ...(saves !== undefined ? { deathSaves: { successes: Number(saves.successes), failures: Number(saves.failures) } } : {}), lower: value.lower };
    }
    default:
      return null;
  }
}

export function parseHandedOver(value: unknown): HandedOver | null {
  if (!isObject(value) || !hasOnly(value, ['effects', 'pauses', 'reported', 'seq', 'edit']) || !isInt(value.reported, 0, SEQ_MAX) || !isInt(value.seq, 0, SEQ_MAX)) return null;
  if (!Array.isArray(value.effects) || value.effects.length > EFFECTS_MAX || !Array.isArray(value.pauses) || value.pauses.length > PAUSES_MAX) return null;
  const effects = value.effects.map(parseEffect);
  const pauses: unknown[] = value.pauses;
  if (!effects.every((effect): effect is OwnEffect => effect !== null) || !pauses.every((seq): seq is number => isInt(seq, 0, SEQ_MAX))) return null;
  const handed = { effects, pauses, reported: value.reported, seq: value.seq };
  if (value.edit === undefined) return handed;
  if (!isObject(value.edit) || !hasOnly(value.edit, ['fought', 'to'])) return null;
  const [fought, to] = [parseTrackFields(value.edit.fought), parseTrackFields(value.edit.to)];
  return fought && to ? { ...handed, edit: { fought, to } } : null;
}
