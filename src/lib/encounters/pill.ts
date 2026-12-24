/**
 * The running fight as one line for every campaign page (plan
 * 20261219_plan_ui_feedback_round.md, 8.1): title, round, whose turn it is
 * and whether the reader's own character acts now or next. Players read the
 * state through `playerView`, so hidden opponents stay unknown. A paused
 * fight has no pill: it waits on the encounters page until it goes on.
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
  /** The round of a pursuit closes; `ownEscape`: an own character may try to get away */
  closing: boolean;
  ownEscape: boolean;
}

/** The pill for `userId`, or null when no fight runs */
export function fightPill(state: EncounterState | null, authority: Authority, userId: string, unknown?: (creatureType: CreatureType | null) => string): FightPill | null {
  if (!state || state.ended) return null;
  const view = authority.dmIds.has(userId) ? state : playerView(state, unknown);
  const own = (item: Combatant) => !!item.characterId && authority.owners.get(item.characterId) === userId;
  const current = view.turn === null ? undefined : view.combatants.find((item) => item.pid === view.turn);
  const closing = view.track?.closing ?? null;
  return {
    title: view.title,
    round: view.round,
    turnName: current ? current.name : null,
    ownTurn: !closing && !!current && own(current),
    ownNext: !closing && upNext(view, own) !== null,
    closing: closing !== null,
    ownEscape: !!closing && view.combatants.some((item) => own(item) && closing.tries.some((entry) => entry.pid === item.pid && entry.outcome === 'open')),
  };
}
