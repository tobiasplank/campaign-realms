/**
 * Pursuits in the state of an encounter (phase E6, house rule; split from
 * state.ts, fix plan documentation/20261223_audit_2a_fixplan.md, S9): start,
 * moves with their strain saves, closed rounds. Changes the fold it is given.
 */
import { naturalOf, type PublicEvent } from './events';
import { find, type Fold } from './fold';
import { applyHitPoints, type HitPointEvent } from './foldHitPoints';
import { HIDE_FROM_LEAD, LEAD_MAX, strainDc } from './pursuit';
import { pursuitSide } from './pursuitState';
import type { ComplicationEvents } from './complicationEvents';
import { applyComplication } from './foldComplications';
import { applyClosing, type ClosingEvent } from './foldEscape';
import { endPursuit } from './foldReturn';
import { applyPlaces, applyTrack } from './foldTrack';
import { comesBack, setArrival } from './foldArrivals';
import type { PursuitMoveRecord } from './stateTypes';

type PursuitEvent = Extract<PublicEvent, { t: 'chase' | 'move' | 'chaseround' | 'chaseoff' | 'pursuit' | 'run' | 'place' | 'away' | 'arrive' | ClosingEvent['t'] | ComplicationEvents['t'] }>;

/** Changes the pursuit; hands on the events of hit points */
export function applyPursuit(fold: Fold, event: PursuitEvent | HitPointEvent, seq: number): void {
  const { state } = fold;
  switch (event.t) {
    case 'chase':
      state.pursuit = { quarry: event.quarry, lead: event.lead, strainFrom: event.strainFrom, round: 1, moves: [], last: [], obstacle: null, outcome: null, exhaustion: state.pursuit?.exhaustion ?? {}, history: [event.lead] };
      break;
    case 'move': {
      const pursuit = state.pursuit;
      const item = find(fold, event.pid);
      if (!pursuit || pursuit.outcome || event.round !== pursuit.round || !item) break;
      const side = pursuitSide(state, item);
      if (!side || pursuit.moves.some((move) => move.pid === item.pid)) break;
      if (event.move !== 'run' && (side !== 'quarry' || (event.move === 'hide' && pursuit.lead < HIDE_FROM_LEAD))) break;
      const natural = naturalOf(event.mode, event.dice);
      const dc = strainDc(pursuit.round, pursuit.strainFrom);
      let strain: PursuitMoveRecord['strain'];
      if (dc !== null && event.con) {
        const total = event.con.dice[0] + event.con.mod;
        strain = { total, dc, failed: total < dc };
        if (strain.failed) {
          pursuit.exhaustion[item.pid] = (pursuit.exhaustion[item.pid] ?? 0) + 1;
          if (item.kind === 'pc') state.pcEffects.push({ seq, pid: item.pid, change: 'exhaustion', born: seq, rev: seq });
          if (item.kind === 'npc') state.npcEffects.push({ seq, pid: item.pid, change: 'exhaustion' });
        }
      }
      pursuit.moves.push({ seq, pid: item.pid, move: event.move, natural, total: natural + event.mod, ...(event.perception !== undefined ? { perception: event.perception } : {}), ...(event.speed !== undefined ? { speed: event.speed } : {}), ...(strain ? { strain } : {}) });
      break;
    }
    case 'chaseround': {
      const pursuit = state.pursuit;
      if (!pursuit || pursuit.outcome || event.round !== pursuit.round) break;
      const obstacles = pursuit.moves.filter((move) => move.move === 'obstacle').map((move) => move.total);
      pursuit.obstacle = obstacles.length > 0 ? Math.max(...obstacles) : null;
      pursuit.lead = event.lead;
      pursuit.history.push(event.lead);
      pursuit.last = pursuit.moves;
      pursuit.moves = [];
      if (event.hidden || event.lead >= LEAD_MAX) pursuit.outcome = 'escaped';
      else if (event.lead <= 0) pursuit.outcome = 'caught';
      else pursuit.round++;
      break;
    }
    case 'chaseoff':
      state.pursuit = null;
      endPursuit(fold, event, seq);
      break;
    case 'away': {
      const item = find(fold, event.pid);
      if (!item) break;
      if (event.on) {
        item.away = true;
        item.arrives = null;
      }
      else comesBack(fold, item, event.init, seq);
      break;
    }
    case 'arrive':
      setArrival(fold, event, seq);
      break;
    case 'place':
      applyPlaces(fold, event, seq);
      break;
    case 'roundend':
    case 'sight':
    case 'slip':
    case 'slipped':
      applyClosing(fold, event, seq);
      break;
    case 'complication':
    case 'idea':
    case 'ideaanswer':
    case 'obstruct':
      applyComplication(fold, event, seq);
      break;
    case 'pursuit':
    case 'run':
      applyTrack(fold, event, seq);
      break;
    default:
      applyHitPoints(fold, event, seq);
  }
}
