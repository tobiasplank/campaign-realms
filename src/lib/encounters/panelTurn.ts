/**
 * What the turn's change does to the open action panel (plan
 * 20261229_plan_fight_field.md): what belonged to the own turn ends with it,
 * what someone prepares meanwhile stays, an open
 * Reaction does not. Pure.
 */
export interface PanelTurn {
  /** Whose turn it was; null when the panel has just opened */
  before: string | null;
  now: string | null;
  /** Who the panel acts for */
  actor: string;
  /** The reader may act for whoever's turn it is now */
  mine: boolean;
  /** A target is being chosen */
  aiming: boolean;
  /** What is chosen is a Reaction: what it answers is over with the turn, and on the own turn it would be taken for the action */
  reaction: boolean;
}

export interface PanelChange {
  /** The actor's own turn is over: attacks left of its Attack action, Advantage and what was open go with it */
  ended: boolean;
  /** Who the panel acts for from now on */
  actor: string;
  /** The choice of a target goes on undisturbed */
  stays: boolean;
}

export function panelAfterTurn({ before, now, actor, mine, aiming, reaction }: PanelTurn): PanelChange {
  const next = mine && now !== null ? now : actor;
  const ended = before === actor;
  return { ended, actor: next, stays: aiming && !reaction && !ended && next === actor };
}
