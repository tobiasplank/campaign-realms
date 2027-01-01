/**
 * Which public events count in the state of an encounter (split from state.ts,
 * fix plan documentation/20261223_audit_2a_fixplan.md, S9): what players may
 * send, and what an event needs to have an effect at its place. A forged or
 * outdated event changes nothing (`[EVT-1]`).
 */
import type { PublicEvent } from './events';
import { find, findEver, ownedBy, type Fold } from './fold';
import { damageOwed, owedSave, recordOf, rerollOpen, resolvable, withdrawable } from './foldAttacks';
import { grabOwed, mayBreak, mayGrab } from './foldGrabs';
import { mayClose } from './foldEscape';
import { isFreeWay, mayComplicate, mayStrike } from './foldComplications';
import { mayGiveUp, mayPlace, mayRun, mayStartPursuit } from './foldTrack';
import { undoablePcEffect } from './stateTypes';
import { mayArrive } from './foldArrivals';
import { lastPause, nextTurn, turnAfter } from './turns';

/** Whether an event takes effect: its author may send it and it fits the state */
export function applies(fold: Fold, event: PublicEvent, authorId: string | null, isDm: boolean): boolean {
  const { state } = fold;
  if (!isDm && !playerMayApply(fold, event, authorId)) return false;
  switch (event.t) {
    case 'resolve':
      return resolvable(fold, event.attack, event.target, event.override === true);
    case 'attack':
      return !!find(fold, event.pid) && !!find(fold, event.target) && (event.run === undefined || mayStrike(fold, { ...event, run: event.run }));
    case 'saveact':
    case 'effect':
      return !!find(fold, event.pid);
    case 'act':
      return !!find(fold, event.pid) && (event.target === undefined || !!find(fold, event.target));
    case 'roll':
      return event.pid === undefined || !!find(fold, event.pid);
    case 'save':
      return event.ability ? !!grabOwed(state, event.act, event.pid) : owedSave(fold, event.act, event.pid);
    case 'dmg':
      return damageOwed(fold, event.attack, event.target, event.damage);
    case 'reroll':
      return rerollOpen(fold, event);
    case 'pcundo':
      return state.pcEffects.some((effect) => effect.seq === event.event && effect.born > lastPause(state) && undoablePcEffect(effect));
    case 'pcset':
      return find(fold, event.pid)?.kind === 'pc';
    case 'withdraw':
      return withdrawable(fold, event.event, authorId);
    // The choice belongs to the lobby, before the first turn
    case 'lobbymode':
      return state.turn === null;
    case 'pursuit':
      return mayStartPursuit(fold, event);
    case 'run':
      return mayRun(fold, event);
    case 'place':
      return mayPlace(fold, event);
    case 'roundend':
    case 'sight':
    case 'slip':
    case 'slipped':
      return mayClose(fold, event);
    case 'complication':
    case 'idea':
    case 'ideaanswer':
    case 'obstruct':
      return mayComplicate(fold, event);
    case 'grab':
      return mayGrab(fold, event);
    case 'break':
      return mayBreak(fold, event);
    case 'giveup':
      return mayGiveUp(fold, event);
    case 'arrive':
      return mayArrive(fold, event);
    // Somebody else ended that turn first: it neither jumps back nor begins the next one twice
    case 'turn':
      return event.ends === undefined || event.ends === state.turnSeq;
    default:
      return true;
  }
}

/** What players may send: actions, rolls and reports of their own characters, and the end of their own turn */
function playerMayApply(fold: Fold, event: PublicEvent, authorId: string | null): boolean {
  const { state } = fold;
  if (authorId === null) return false;
  const own = (pid: string) => ownedBy(fold, find(fold, pid), authorId);
  switch (event.t) {
    // Checked for every author by `withdrawable`
    case 'withdraw':
      return true;
    case 'attack':
    case 'saveact':
    case 'effect':
    case 'save':
    case 'act':
    case 'grab':
    case 'reroll':
    case 'cond':
    case 'conc':
    case 'concsave':
    case 'deathsave':
    case 'giveup':
    case 'move':
      return own(event.pid);
    // Also after a DM role took the character out: what happened before is booked later
    case 'pcstate':
      return ownedBy(fold, findEver(fold, event.pid), authorId);
    case 'dmg': {
      const record = recordOf(fold, event.attack, event.target);
      return !!record && own(record.pid);
    }
    // The own character on its own turn
    case 'run':
      return event.runs.length === 1 && own(event.runs[0].pid) && state.turn === event.runs[0].pid;
    case 'break':
      return own(event.pid) && state.turn === event.pid;
    case 'obstruct':
    case 'idea':
      return own(event.pid);
    // Whoever ends the last turn rolled that the way is free
    case 'complication':
      return state.turn !== null && own(state.turn) && !state.track?.closing && isFreeWay(event);
    case 'letgo':
      return own(event.by);
    // Whoever ends the last turn opens the closing step
    case 'roundend':
      return state.turn !== null && own(state.turn);
    case 'slip':
      return event.rolls.length === 1 && own(event.rolls[0].pid);
    // A player rolls as nobody or as an own character
    case 'roll':
      return event.pid === undefined || own(event.pid);
    case 'init':
      return own(event.pid) && find(fold, event.pid)?.initiative === null;
    case 'flee':
      return own(event.pid) && state.turn === null;
    case 'turn': {
      // The plain order counts too: that is what fights from before `turnAfter` hold
      const next = [turnAfter(state), nextTurn(state)].find((item) => item?.pid === event.pid);
      // The closing step of a pursuit's round belongs to DM roles
      return state.turn !== null && !state.track?.closing && own(state.turn) && next?.round === event.round;
    }
    default:
      return false;
  }
}
