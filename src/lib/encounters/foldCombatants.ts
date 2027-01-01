/**
 * Combatants, turns and the course of the fight in the state of an encounter
 * (split from state.ts, fix plan documentation/20261223_audit_2a_fixplan.md,
 * S9): lobby, joining and leaving, initiative and order, what players see of
 * opponents, the end. Changes the fold it is given.
 */
import type { JoinedCombatant, PublicEvent } from './events';
import type { Combatant } from './stateTypes';
import { freeName } from './arrivals';
import { campsOf } from './factionState';
import { arrive, moveLater, told } from './foldArrivals';
import { applyFactions, isFactionEvent } from './foldFactions';
import { campOf } from './sides';
import { find, reorder, startTurn, type Fold } from './fold';
import { release } from './foldGrabs';
import { applyPursuit } from './foldPursuit';
import { beginTurn, enterRound, giveUpRun, leaveTrack } from './foldTrack';
import { nextTurn } from './turns';

type CourseEvent = Exclude<PublicEvent, { t: 'attack' | 'act' | 'roll' | 'dmg' | 'reroll' | 'saveact' | 'save' | 'effect' | 'resolve' | 'withdraw' | 'grab' | 'break' | 'letgo' }>;

/** Changes the course of the fight; hands on the events of pursuits and hit points */
export function applyCourse(fold: Fold, event: CourseEvent, seq: number): void {
  const { state } = fold;
  if (isFactionEvent(event)) {
    applyFactions(fold, event, seq, false);
    return;
  }
  switch (event.t) {
    case 'start':
      state.title = event.title;
      break;
    case 'brief': {
      const { t: _t, ...brief } = event;
      state.brief = brief;
      break;
    }
    case 'story':
      state.slides = event.slides;
      break;
    case 'join':
      for (const item of event.combatants) {
        if (find(fold, item.pid)) continue;
        const joined = newCombatant(item, fold.joined++);
        // Of a secret reinforcement DM roles have the values already
        const known = state.reserve.find((entry) => entry.item.pid === item.pid)?.item;
        state.reserve = state.reserve.filter((entry) => entry.item !== known);
        // Two DM roles may announce different ones under the same number
        if (item.arrives !== undefined && !item.hidden) joined.name = freeName(item.name, state.combatants.filter((other) => !other.hidden).map((other) => other.name));
        state.combatants.push(known ? withValues(joined, known) : joined);
        if (known && known.arrives !== item.arrives) moveLater(fold, item.pid, known.arrives);
      }
      arrive(fold, seq);
      campsOf(state);
      reorder(fold);
      break;
    case 'unveil': {
      const item = find(fold, event.pid);
      if (item?.hidden) {
        item.hidden = false;
        item.creatureType = null;
        item.name = event.name;
        item.image = event.image ?? null;
      }
      break;
    }
    case 'look': {
      const item = find(fold, event.pid);
      if (item && !item.characterId) item.image = event.image;
      break;
    }
    case 'leave':
      if (state.turn === event.pid) {
        // The turn passes on before the combatant leaves
        const next = nextTurn(state);
        state.turn = next && next.pid !== event.pid ? next.pid : null;
        if (next && next.pid !== event.pid) {
          enterRound(fold, next.round, seq);
          startTurn(fold, next.pid, seq);
        }
      }
      if (event.owed) {
        // Nobody holds it any more, and its sheet has to know while it is still in the fight
        release(fold, (hold) => hold.target === event.pid, seq);
        state.left.push(...state.combatants.filter((item) => item.pid === event.pid && item.kind === 'pc' && item.characterId));
      }
      state.combatants = state.combatants.filter((item) => item.pid !== event.pid);
      fold.fixed = fold.fixed.filter((pid) => pid !== event.pid);
      leaveTrack(fold, event.pid);
      told(fold, [event.pid]);
      break;
    case 'init':
    case 'inits':
      for (const roll of event.t === 'init' ? [event] : event.rolls) {
        const item = find(fold, roll.pid);
        if (!item) continue;
        item.initiative = roll.value;
        item.initMod = roll.mod;
        item.dice = roll.dice;
      }
      reorder(fold);
      break;
    case 'order':
      fold.fixed = event.pids.filter((pid) => find(fold, pid));
      reorder(fold);
      break;
    case 'turn':
      if (find(fold, event.pid)) beginTurn(fold, event, seq);
      break;
    case 'health': {
      const item = find(fold, event.pid);
      if (item) item.health = event.state;
      break;
    }
    case 'reveal': {
      const item = find(fold, event.pid);
      if (item) item.revealed = { ac: event.ac, hp: event.hp, hpMax: event.hpMax };
      break;
    }
    case 'hide': {
      const item = find(fold, event.pid);
      if (item) item.revealed = null;
      break;
    }
    case 'giveup': {
      const item = find(fold, event.pid);
      // In a pursuit nobody gives up the fight, only the run
      if (item && event.on && giveUpRun(fold, event.pid, seq)) break;
      if (item?.kind === 'pc') item.gaveUp = event.on;
      break;
    }
    case 'flee': {
      // Only a wish in the lobby: once the fight or a pursuit runs a new one no longer counts
      const item = find(fold, event.pid);
      if (item?.kind === 'pc' && state.turn === null && !state.pursuit) item.wish = event.on ? 'flee' : 'fight';
      break;
    }
    case 'lobbymode':
      state.lobbyMode = event.mode === 'open' ? null : event.mode;
      break;
    case 'end':
      state.ended = true;
      state.result = event.result ?? null;
      state.xp = event.xp ?? null;
      break;
    default:
      applyPursuit(fold, event, seq);
  }
}

/** What only DM roles know of a combatant; a hidden one has its name and picture from there too */
function withValues(joined: Combatant, { name, image, stats, hp, attacks, conSave, saves, multi, npcId, source, resources, chase, initMod, faction, side }: Combatant): Combatant {
  return { ...joined, ...(joined.initiative === null ? { initMod } : {}), ...(faction?.hidden ? { faction, side } : {}), stats, hp, attacks, conSave, saves, multi, npcId, source, resources, chase, ...(joined.hidden ? { name: name || joined.name, image: image ?? joined.image } : {}) };
}

export function newCombatant(item: JoinedCombatant, joined: number): Combatant {
  return {
    pid: item.pid,
    name: item.name,
    side: item.side,
    camp: campOf(item.side),
    faction: null,
    kind: item.kind,
    ...(item.characterId ? { characterId: item.characterId } : {}),
    surprised: item.surprised === true,
    initiative: item.init?.value ?? null,
    initMod: item.init?.mod ?? 0,
    dice: item.init?.dice ?? [],
    health: 'unhurt',
    revealed: null,
    stats: null,
    hp: null,
    pc: null,
    reports: [],
    pendingHp: 0,
    reported: 0,
    awaiting: false,
    setPending: null,
    attacks: [],
    conSave: null,
    saves: {},
    multi: [],
    npcId: null,
    source: null,
    resources: [],
    conditions: [],
    concentrating: false,
    concBack: null,
    gaveUp: false,
    away: item.arrives !== undefined,
    arrives: item.arrives ?? null,
    there: item.arrives === undefined,
    acted: 0,
    wish: null,
    concChecks: [],
    joined,
    chase: null,
    image: item.image ?? null,
    spent: [],
    hidden: item.hidden === true,
    creatureType: item.creatureType ?? null,
    dodging: false,
  };
}
