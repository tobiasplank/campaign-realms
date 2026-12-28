/**
 * Ending the running turn, the same from the fight's page and from a map
 * that shows the fight (plan documentation/20261227_plan_map_figures.md,
 * 4.1). Both take the whole state (`stateOf`), never what `playerView`
 * leaves of it. Whether the event counts is decided by every reader.
 */
import type { OutgoingEvent } from './client';
import { endTurn } from './complications';
import { trackDecided } from './pursuitState';
import type { Combatant, EncounterState } from './stateTypes';
import { nextTurn } from './turns';

/**
 * What ends the turn; empty when nobody could come next. Where the round's
 * die would be rolled, `hiddenNow` asks whether hidden rolls are on at this
 * moment: a page that stood open may not know of a switch yet, and an open
 * roll can't be taken back.
 */
export async function turnEndEvents(state: EncounterState, hiddenNow: () => Promise<boolean>): Promise<OutgoingEvent[]> {
  const secret = endTurn(state, undefined, true);
  const rolls = secret.some((event) => event.t === 'roundend' && event.hidden);
  const events = rolls && !(await hiddenNow()) ? endTurn(state) : secret;
  return events.map((event) => ({ scope: 'all', event }));
}

/** DM roles end every turn, players that of their own character; never in the lobby or while the round of a pursuit closes */
export function mayEndTurn(state: EncounterState, reader: { isDm: boolean; owns: (item: Combatant) => boolean }): boolean {
  if (state.ended || state.pursuit || state.turn === null || !nextTurn(state)) return false;
  if (state.track && (state.track.closing || trackDecided(state))) return false;
  const current = state.combatants.find((item) => item.pid === state.turn);
  return reader.isDm || (current !== undefined && reader.owns(current));
}
