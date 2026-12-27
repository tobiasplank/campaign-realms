/**
 * Ending the running turn, the same from the fight's page and from a map
 * that shows the fight (plan documentation/20261227_plan_map_figures.md,
 * 4.1). Both take the whole state (`stateOf`), never what `playerView`
 * leaves of it. Pure; whether the event counts is decided by every reader.
 */
import type { OutgoingEvent } from './client';
import { endTurn } from './complications';
import { trackDecided } from './pursuitState';
import type { Combatant, EncounterState } from './stateTypes';
import { nextTurn } from './turns';

/** What ends the turn; empty when nobody could come next. `hidden`: the module's hidden rolls are on */
export const turnEndEvents = (state: EncounterState, hidden: boolean): OutgoingEvent[] => endTurn(state, undefined, hidden).map((event) => ({ scope: 'all', event }));

/** DM roles end every turn, players that of their own character; never in the lobby or while the round of a pursuit closes */
export function mayEndTurn(state: EncounterState, reader: { isDm: boolean; owns: (item: Combatant) => boolean }): boolean {
  if (state.ended || state.pursuit || state.turn === null || !nextTurn(state)) return false;
  if (state.track && (state.track.closing || trackDecided(state))) return false;
  const current = state.combatants.find((item) => item.pid === state.turn);
  return reader.isDm || (current !== undefined && reader.owns(current));
}
