/**
 * Takes a rest of the group over into a sheet (plan
 * 20261229_plan_shared_rest.md): the owner's browser does it, right away or
 * at the next visit, and the play state remembers the newest one, so a rest
 * counts once on every device. The effects are those of a rest on the sheet.
 */
import type { RulesContent } from '../rules/srd521/content';
import type { CharacterBuild } from '../rules/srd521/types';
import { restOfLength, type RestLength } from '../calendar/time';
import { longRestEndingDay, shortRest, spentHitDice, type CharacterPlayState, type PlayLimits, type RestDay } from '../play/state';
import { canRest } from './gains';

/** A rest that has started; `at`: its start as the server counts, in milliseconds, later than every rest before it */
export interface StartedRest {
  id: string;
  at: number;
  minutes: number;
}

/** The sheet holds this rest, or a later one of the group */
export const holdsRest = (state: CharacterPlayState, rest: Pick<StartedRest, 'at'>): boolean => (state.groupRest?.at ?? 0) >= rest.at;

/** SRD trait Trance: a Long Rest takes 4 hours */
export const finishesInTrance = (build: Pick<CharacterBuild, 'species'>, content: RulesContent): boolean =>
  !!build.species && !!content.get('species', build.species)?.data.traits.some((trait) => trait.key === 'trance');

/** What the rest needs besides the sheet, only asked for in a Long Rest */
export interface LongRestRolls {
  needs: { food: number; water: number } | null;
  regained: Readonly<Record<string, number>>;
  foodSave?: number;
}

export interface TakenRest extends RestDay {
  /** null: at 0 hit points nobody rests, or it was too short */
  kind: RestLength | null;
}

/** null when the sheet holds the rest already */
export function takeRest(state: CharacterPlayState, limits: PlayLimits, rest: StartedRest, trance: boolean, rolls: () => LongRestRolls): TakenRest | null {
  if (holdsRest(state, rest)) return null;
  const kind = canRest(state, limits) ? restOfLength(rest.minutes, trance) : null;
  const groupRest = { id: rest.id, at: rest.at };
  if (kind === null) return { kind, state: { ...state, groupRest }, day: null };
  if (kind === 'long') {
    const { needs, regained, foodSave } = rolls();
    const { state: rested, day } = longRestEndingDay(state, limits, needs, regained, foodSave);
    return { kind, state: { ...rested, groupRest }, day };
  }
  const rested = shortRest(state, limits);
  // The player rolls their own dice, also days later: until the next rest or fight
  const dice = limits.hitDice.some(({ die, count }) => spentHitDice(state, die) < count);
  return { kind, state: { ...rested, groupRest: { ...groupRest, ...(dice ? { dice: true } : {}) } }, day: null };
}

/** The player is done with their Hit Point Dice, or a fight began */
export function endRestDice(state: CharacterPlayState): CharacterPlayState {
  if (!state.groupRest?.dice) return state;
  const { id, at } = state.groupRest;
  return { ...state, groupRest: { id, at } };
}
