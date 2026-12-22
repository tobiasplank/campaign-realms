/**
 * The running fight as one line for every campaign page (plan
 * 20261219_plan_ui_feedback_round.md, 8.1): title, round, whose turn it is
 * and whether the reader's own character acts now or next. Players read the
 * state through `playerView`, so hidden opponents stay unknown.
 */
import { playerView } from './conceal';
import type { CreatureType } from '../srd/schema';
import { upNext, type Authority, type Combatant, type EncounterState } from './state';

export interface FightPill {
  title: string;
  round: number;
  /** Name of the combatant whose turn it is; null before the first turn */
  turnName: string | null;
  /** An own character acts now */
  ownTurn: boolean;
  /** An own character acts next */
  ownNext: boolean;
  /** A DM role paused the fight: nobody acts */
  paused: boolean;
}

/** The pill for `userId`, or null when no fight runs */
export function fightPill(state: EncounterState | null, authority: Authority, userId: string, unknown?: (creatureType: CreatureType | null) => string, paused = false): FightPill | null {
  if (!state || state.ended) return null;
  const view = authority.dmIds.has(userId) ? state : playerView(state, unknown);
  const own = (item: Combatant) => !!item.characterId && authority.owners.get(item.characterId) === userId;
  const current = view.turn === null ? undefined : view.combatants.find((item) => item.pid === view.turn);
  return {
    title: view.title,
    round: view.round,
    turnName: current ? current.name : null,
    ownTurn: !paused && !!current && own(current),
    ownNext: !paused && upNext(view, own) !== null,
    paused,
  };
}
