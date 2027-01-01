/**
 * State of a running encounter (phase P5d), derived from its events in
 * order. Pure; every reader computes the same state from the same events.
 *
 * Authority: DM roles may write every event. A player may only roll the
 * initiative of their own character (once) and end their own turn (the
 * next turn must be the one the order gives). Other events by players are
 * ignored, so a manipulated client can't change the fight.
 *
 * Order: initiative high to low; ties by initiative modifier, then by when
 * the combatant joined. An 'order' event by a DM role fixes the order of the
 * listed combatants; others (joined or rolled later) are placed by their
 * initiative among them. Combatants without initiative come last.
 *
 * This file is the entrance (fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9): it goes through the events;
 * what an event does stands in the fold*.ts file of its group (each hands on
 * the events of the others: actions, course, pursuit, hit points), the shape of
 * the state in stateTypes.ts, the order in turns.ts and pursuits in
 * pursuitState.ts. Other code imports from here.
 */
import type { DmEvent, EncounterEvent, EncounterResult, PublicEvent } from './events';
import { resume, spend, startFold, type Fold } from './fold';
import { applyAction } from './foldAttacks';
import { applyDm } from './foldDm';
import { settleHolds } from './foldGrabs';
import { applies } from './foldPermissions';
import { chaseEnds } from './pursuitState';
import type { Authority, EncounterState } from './stateTypes';
import { isDown } from './turns';

export * from './stateTypes';
export * from './turns';
export { isUnknown, mayBeFoe, opposes, ownFaction, relationBetween } from './factionState';
export { pursuitSide, pursuitStanding } from './pursuitState';
export { closePursuitRound, pursuitExhaustion, pursuitSpeedBonus } from './pursuitRound';

/** Folds the events (sorted by seq) into the state */
export function deriveState(events: readonly EncounterEvent[], authority: Authority): EncounterState {
  const fold = startFold(authority);
  const { state, pauses } = fold;
  for (const entry of [...events].sort((a, b) => a.seq - b.seq)) {
    if (state.ended) break;
    while (fold.passed < pauses.length && pauses[fold.passed].seq < entry.seq) resume(fold, pauses[fold.passed]);
    fold.current = entry.seq;
    const isDm = entry.authorId !== null && fold.acting.dmIds.has(entry.authorId);
    if (entry.scope === 'gm') {
      if (isDm) {
        applyDm(fold, entry.event as DmEvent, entry.seq);
        state.accepted.push(entry.seq);
      }
      continue;
    }
    const event = entry.event as PublicEvent;
    if (!applies(fold, event, entry.authorId, isDm)) continue;
    state.accepted.push(entry.seq);
    markAction(fold, event, entry.seq, isDm);
    applyAction(fold, event, entry.seq, entry.authorId, isDm);
    settleHolds(fold, entry.seq);
  }
  while (!state.ended && fold.passed < pauses.length && pauses[fold.passed].resumedAt !== null) resume(fold, pauses[fold.passed]);
  return state;
}

/** Notes an action for the action economy and for taking it back (S1, G5) */
function markAction(fold: Fold, event: PublicEvent, seq: number, isDm: boolean): void {
  // Tearing loose costs the action and stays done
  if (event.t === 'break') spend(fold, event.pid, undefined);
  if (event.t !== 'attack' && event.t !== 'saveact' && event.t !== 'effect' && event.t !== 'act' && event.t !== 'grab') return;
  // A grab as part of a Dash is paid with it
  if (event.t === 'grab' && event.run) return;
  const { actionMarks } = fold.state;
  const used = spend(fold, event.pid, event.cost);
  const last = actionMarks.findLast((mark) => mark.pid === event.pid);
  if (event.t === 'attack' && event.more && last && !last.withdrawn) last.events.push(seq);
  else if (used) actionMarks.push({ seq, events: [seq], pid: event.pid, byDm: isDm, cost: used, ...('paid' in event && event.paid ? { paid: event.paid } : {}) });
}

/**
 * Whether the fight looks decided (phase E4), for the DM's end prompt:
 * victory when nobody hostile to the players stands; defeat when more than half of the
 * player characters gave up, or when every player character is dying or dead
 * and every ally is defeated.
 */
export function decidedResult(state: EncounterState): EncounterResult | null {
  if (state.ended || state.turn === null) return null;
  // Hidden factions count too: only DM roles are asked
  const foes = state.combatants.filter((item) => item.camp === 'foe' && !item.away);
  const players = state.combatants.filter((item) => item.kind === 'pc' && item.side === 'players');
  const allies = state.combatants.filter((item) => item.camp === 'friend' && item.side !== 'players');
  if (players.length > 0 && players.filter((item) => item.gaveUp).length * 2 > players.length) return 'defeat';
  if (players.length > 0 && players.every(isDown) && allies.every(isDown)) return 'defeat';
  // Opponents who made peace no longer stand against the players
  const opposed = foes.length > 0 || state.combatants.some((item) => item.side === 'enemies');
  // Pursuers that turned back or ran out of breath may come back: they stay out, but nobody beat them
  if (foes.some((item) => item.health !== 'defeated')) return null;
  // Reinforcements are still on the way; one that was beaten before is none
  if ([...state.combatants, ...state.reserve.map(({ item }) => item)].some((item) => item.camp === 'foe' && item.away && item.arrives !== null && item.health !== 'defeated')) return null;
  const ends = chaseEnds(state);
  if (state.combatants.some((item) => item.camp === 'foe' && item.away && item.health !== 'defeated' && ends.get(item.pid)?.side === 'pursuer')) return null;
  return opposed ? 'victory' : null;
}
