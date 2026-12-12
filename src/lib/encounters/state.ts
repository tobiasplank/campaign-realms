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
 */
import type { EncounterSide } from './prepared';
import type { ToggleCondition } from '../play/conditions';
import { applyHpChange, attackTotal, concentrationDc, damageTotal, isCritical, naturalOf, type AttackOption, type AttackOutcome, type CombatantKind, type DmEvent, type EncounterEvent, type HealthState, type HitPoints, type PcHitPoints, type PublicEvent, type ResourceEntry, type Revealed } from './events';

export interface Combatant {
  pid: string;
  name: string;
  side: EncounterSide;
  kind: CombatantKind;
  characterId?: string;
  surprised: boolean;
  initiative: number | null;
  initMod: number;
  /** Dice of the initiative roll (two when surprised) */
  dice: number[];
  health: HealthState;
  revealed: Revealed | null;
  /** DM roles only (scope gm) */
  stats: { ac: number | null; hpMax: number | null } | null;
  /** DM roles only: tracked hit points of monsters and NPCs (phase P6a) */
  hp: HitPoints | null;
  /** Player characters: hit points the owner's browser last reported (phase P6b) */
  pc: PcHitPoints | null;
  /** Player characters: changes by DM roles the owner's browser hasn't confirmed yet */
  pendingHp: number;
  /** DM roles only: attacks from the stat block (phase P6c) */
  attacks: AttackOption[];
  /** DM roles only: Constitution save bonus from the stat block (phase P6d) */
  conSave: number | null;
  /** DM roles only: the NPC behind the combatant */
  npcId: string | null;
  /** DM roles only: the stat block behind a monster (`srd:<slug>`, `creature:<id>`) */
  source: string | null;
  /** DM roles only: limited abilities with their spent uses */
  resources: TrackedResource[];
  conditions: ToggleCondition[];
  concentrating: boolean;
  /** DCs of Constitution saves the combatant still owes after damage */
  concChecks: number[];
  /** Order of joining, for ties */
  joined: number;
}

/** An attack and how it was resolved (phase P6c) */
export interface AttackRecord {
  seq: number;
  pid: string;
  target: string;
  name: string;
  natural: number;
  total: number;
  critical: boolean;
  /** Rolled damage */
  damage: number;
  outcome: AttackOutcome | 'pending';
  /** Damage the outcome applied */
  applied: number;
}

/** A change to a player character's hit points the owner's browser books (phase P6b, P6c) */
export type PcEffect =
  | { seq: number; pid: string; change: 'damage' | 'heal' | 'temp'; amount: number; critical: boolean }
  | { seq: number; pid: string; change: 'condition'; condition: ToggleCondition; on: boolean }
  | { seq: number; pid: string; change: 'deathsave'; die: number };

/** A change to an NPC's hit points or conditions a DM role's browser books into the NPC's play state */
export type NpcEffect =
  | Exclude<PcEffect, { change: 'deathsave' }>
  /** Spent uses of a limited ability, as they are now */
  | { seq: number; pid: string; change: 'spent'; key: string; spent: number };

/** A limited ability in the encounter; `due` asks for the Recharge roll of this turn */
export interface TrackedResource extends ResourceEntry {
  spent: number;
  due: boolean;
}

export interface EncounterState {
  title: string;
  round: number;
  /** Whose turn it is; null before the first turn */
  turn: string | null;
  combatants: Combatant[];
  ended: boolean;
  notes: string | null;
  /** Numbers of the events that took effect, in order */
  accepted: number[];
  attacks: AttackRecord[];
  pcEffects: PcEffect[];
  /** DM roles only: changes to NPCs (their id is in the DM-only stats) */
  npcEffects: NpcEffect[];
}

export interface Authority {
  /** DM roles of the campaign */
  dmIds: ReadonlySet<string>;
  /** Owner of each player character */
  owners: ReadonlyMap<string, string>;
}

/** Conditions that end concentration (they include Incapacitated) */
const INCAPACITATING = new Set<ToggleCondition>(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']);

export const emptyState = (): EncounterState => ({ title: '', round: 0, turn: null, combatants: [], ended: false, notes: null, accepted: [], attacks: [], pcEffects: [], npcEffects: [] });

const byInitiative = (a: Combatant, b: Combatant): number => {
  if (a.initiative === null || b.initiative === null) return a.initiative === null ? (b.initiative === null ? a.joined - b.joined : 1) : -1;
  return b.initiative - a.initiative || b.initMod - a.initMod || a.joined - b.joined;
};

/** Combatants in turn order */
export function turnOrder(combatants: readonly Combatant[], fixed: readonly string[]): Combatant[] {
  const sorted = [...combatants].sort(byInitiative);
  const pinned = fixed.map((pid) => combatants.find((item) => item.pid === pid)).filter((item): item is Combatant => item !== undefined && item.initiative !== null);
  if (pinned.length === 0) return sorted;
  const pinnedSet = new Set(pinned.map((item) => item.pid));
  const result = [...pinned];
  for (const item of sorted) {
    if (pinnedSet.has(item.pid)) continue;
    if (item.initiative === null) {
      result.push(item);
      continue;
    }
    // Before the first ranked combatant that would come after it
    const index = result.findIndex((other) => other.initiative === null || byInitiative(item, other) < 0);
    result.splice(index === -1 ? result.length : index, 0, item);
  }
  return result;
}

/** Who acts after `pid`, and in which round; the first in order when nobody acted yet */
export function nextTurn(state: EncounterState): { pid: string; round: number } | null {
  const ready = state.combatants.filter((item) => item.initiative !== null);
  if (ready.length === 0) return null;
  const index = state.turn ? ready.findIndex((item) => item.pid === state.turn) : -1;
  if (index === -1) return { pid: ready[0].pid, round: Math.max(1, state.round) };
  const next = index + 1 < ready.length ? ready[index + 1] : ready[0];
  return { pid: next.pid, round: index + 1 < ready.length ? state.round : state.round + 1 };
}

/** Folds the events (sorted by seq) into the state */
export function deriveState(events: readonly EncounterEvent[], authority: Authority): EncounterState {
  const state = emptyState();
  let fixed: string[] = [];
  let joined = 0;
  const find = (pid: string) => state.combatants.find((item) => item.pid === pid);
  const reorder = () => {
    state.combatants = turnOrder(state.combatants, fixed);
  };

  for (const entry of [...events].sort((a, b) => a.seq - b.seq)) {
    if (state.ended) break;
    const isDm = entry.authorId !== null && authority.dmIds.has(entry.authorId);
    if (entry.scope === 'gm') {
      if (isDm) {
        applyDm(entry.event as DmEvent, entry.seq);
        state.accepted.push(entry.seq);
      }
      continue;
    }
    const event = entry.event as PublicEvent;
    if (!isDm && !playerMayApply(event, entry.authorId)) continue;
    if (event.t === 'resolve' && !resolvable(event.attack, event.override === true)) continue;
    if (event.t === 'attack' && (!find(event.pid) || !find(event.target))) continue;
    state.accepted.push(entry.seq);
    switch (event.t) {
      case 'start':
        state.title = event.title;
        break;
      case 'join':
        for (const item of event.combatants) {
          if (find(item.pid)) continue;
          state.combatants.push({
            pid: item.pid,
            name: item.name,
            side: item.side,
            kind: item.kind,
            ...(item.characterId ? { characterId: item.characterId } : {}),
            surprised: item.surprised === true,
            initiative: null,
            initMod: 0,
            dice: [],
            health: 'unhurt',
            revealed: null,
            stats: null,
            hp: null,
            pc: null,
            pendingHp: 0,
            attacks: [],
            conSave: null,
            npcId: null,
            source: null,
            resources: [],
            conditions: [],
            concentrating: false,
            concChecks: [],
            joined: joined++,
          });
        }
        reorder();
        break;
      case 'leave':
        if (state.turn === event.pid) {
          // The turn passes on before the combatant leaves
          const next = nextTurn(state);
          state.turn = next && next.pid !== event.pid ? next.pid : null;
          if (next && next.pid !== event.pid) {
            state.round = next.round;
            startTurn(next.pid, entry.seq);
          }
        }
        state.combatants = state.combatants.filter((item) => item.pid !== event.pid);
        fixed = fixed.filter((pid) => pid !== event.pid);
        break;
      case 'init':
      case 'inits':
        for (const roll of event.t === 'init' ? [event] : event.rolls) {
          const item = find(roll.pid);
          if (!item) continue;
          item.initiative = roll.value;
          item.initMod = roll.mod;
          item.dice = roll.dice;
        }
        reorder();
        break;
      case 'order':
        fixed = event.pids.filter((pid) => find(pid));
        reorder();
        break;
      case 'turn':
        if (find(event.pid)) {
          state.turn = event.pid;
          state.round = event.round;
          startTurn(event.pid, entry.seq);
        }
        break;
      case 'health': {
        const item = find(event.pid);
        if (item) item.health = event.state;
        break;
      }
      case 'reveal': {
        const item = find(event.pid);
        if (item) item.revealed = { ac: event.ac, hp: event.hp, hpMax: event.hpMax };
        break;
      }
      case 'hide': {
        const item = find(event.pid);
        if (item) item.revealed = null;
        break;
      }
      case 'pchp': {
        const item = find(event.pid);
        if (item?.kind === 'pc') {
          item.pendingHp++;
          state.pcEffects.push({ seq: entry.seq, pid: item.pid, change: event.change, amount: event.amount, critical: event.critical === true });
          if (event.change === 'damage') damaged(item, event.amount);
        }
        break;
      }
      case 'cond': {
        const item = find(event.pid);
        if (!item) break;
        item.conditions = event.on ? [...new Set([...item.conditions, event.condition])] : item.conditions.filter((condition) => condition !== event.condition);
        if (event.on && INCAPACITATING.has(event.condition)) endConcentration(item);
        if (item.kind === 'pc') {
          item.pendingHp++;
          state.pcEffects.push({ seq: entry.seq, pid: item.pid, change: 'condition', condition: event.condition, on: event.on });
        } else if (item.kind === 'npc') {
          state.npcEffects.push({ seq: entry.seq, pid: item.pid, change: 'condition', condition: event.condition, on: event.on });
        }
        break;
      }
      case 'conc': {
        const item = find(event.pid);
        if (!item) break;
        if (event.on) item.concentrating = true;
        else endConcentration(item);
        break;
      }
      case 'concsave': {
        const item = find(event.pid);
        if (!item) break;
        const index = item.concChecks.indexOf(event.dc);
        if (index >= 0) item.concChecks.splice(index, 1);
        if (naturalOf(event.mode, event.dice) + event.mod < event.dc) endConcentration(item);
        break;
      }
      case 'deathsave': {
        const item = find(event.pid);
        if (item?.kind === 'pc') {
          item.pendingHp++;
          state.pcEffects.push({ seq: entry.seq, pid: item.pid, change: 'deathsave', die: event.die });
        }
        break;
      }
      case 'attack':
        state.attacks.push({
          seq: entry.seq,
          pid: event.pid,
          target: event.target,
          name: event.name,
          natural: naturalOf(event.mode, event.dice),
          total: attackTotal(event),
          critical: isCritical(event),
          damage: damageTotal(event),
          outcome: 'pending',
          applied: 0,
        });
        break;
      case 'resolve': {
        const record = state.attacks.find((item) => item.seq === event.attack)!;
        const delta = event.amount - record.applied;
        const first = record.outcome === 'pending';
        record.outcome = event.outcome;
        record.applied = event.amount;
        const target = find(record.target);
        if (!target || delta === 0) break;
        if (target.kind === 'pc') {
          target.pendingHp++;
          state.pcEffects.push({ seq: entry.seq, pid: target.pid, change: delta > 0 ? 'damage' : 'heal', amount: Math.abs(delta), critical: delta > 0 && first && record.critical });
        } else if (target.hp) {
          target.hp = applyHpChange(target.hp, delta > 0 ? 'damage' : 'heal', Math.abs(delta));
          if (target.kind === 'npc') state.npcEffects.push({ seq: entry.seq, pid: target.pid, change: delta > 0 ? 'damage' : 'heal', amount: Math.abs(delta), critical: delta > 0 && first && record.critical });
        }
        if (delta > 0) damaged(target, delta);
        break;
      }
      case 'pcstate': {
        const item = find(event.pid);
        if (item?.kind === 'pc') {
          item.pc = { hp: event.hp, hpMax: event.hpMax, temp: event.temp, dying: event.dying, dead: event.dead, conditions: event.conditions, deathSaves: event.deathSaves };
          item.pendingHp = 0;
          item.conditions = event.conditions;
          if (event.dying || event.dead) endConcentration(item);
        }
        break;
      }
      case 'end':
        state.ended = true;
        break;
    }
  }
  return state;

  function applyDm(event: DmEvent, seq: number) {
    if (event.t === 'notes') {
      state.notes = event.text;
      return;
    }
    if (event.t === 'use' || event.t === 'recharge') {
      const item = find(event.pid);
      const resource = item?.resources.find((candidate) => candidate.key === event.key);
      if (!item || !resource) return;
      const before = resource.spent;
      if (event.t === 'use') {
        resource.spent = Math.min(resource.max, Math.max(0, resource.spent + event.delta));
      } else if (resource.reset === 'recharge') {
        resource.due = false;
        if (event.die >= (resource.min ?? 6)) resource.spent = 0;
      }
      if (resource.spent !== before) spentChanged(item, resource, seq);
      return;
    }
    if (event.t === 'hp') {
      const item = find(event.pid);
      if (item && item.kind !== 'pc') {
        item.hp = applyHpChange(item.hp, event.change, event.amount);
        // The maximum stays the NPC sheet's; only changes within it are booked
        if (item.kind === 'npc' && item.hp && event.change !== 'max') state.npcEffects.push({ seq, pid: item.pid, change: event.change, amount: event.amount, critical: false });
        if (event.change === 'damage') damaged(item, event.amount);
      }
      return;
    }
    for (const entry of event.entries) {
      const item = find(entry.pid);
      if (!item) continue;
      item.stats = { ac: entry.ac, hpMax: entry.hpMax };
      if (entry.attacks) item.attacks = entry.attacks;
      if (entry.conSave !== undefined) item.conSave = entry.conSave;
      if (entry.npcId && item.kind === 'npc') item.npcId = entry.npcId;
      if (entry.source && item.kind === 'monster') item.source = entry.source;
      if (entry.resources) item.resources = entry.resources.map((resource) => ({ ...resource, spent: resource.spent ?? 0, due: false }));
      if (!item.hp && entry.hpMax !== null && item.kind !== 'pc') item.hp = { hp: entry.hp ?? entry.hpMax, hpMax: entry.hpMax, temp: entry.temp ?? 0 };
      if (item.initiative === null) item.initMod = entry.initMod;
    }
  }

  /** Start of a combatant's turn: Legendary Action uses return, spent Recharge abilities ask for their d6 */
  function startTurn(pid: string, seq: number) {
    const item = find(pid);
    if (!item) return;
    for (const resource of item.resources) {
      if (resource.reset === 'turn' && resource.spent > 0) {
        resource.spent = 0;
        spentChanged(item, resource, seq);
      }
      resource.due = resource.reset === 'recharge' && resource.spent > 0;
    }
  }

  function spentChanged(item: Combatant, resource: TrackedResource, seq: number) {
    if (item.kind === 'npc') state.npcEffects.push({ seq, pid: item.pid, change: 'spent', key: resource.key, spent: resource.spent });
  }

  /** Damage to a concentrating combatant asks for a Constitution save; 0 hit points end concentration */
  function damaged(item: Combatant, amount: number) {
    if (!item.concentrating) return;
    if (item.hp && item.hp.hp === 0) {
      endConcentration(item);
      return;
    }
    item.concChecks.push(concentrationDc(amount));
  }

  function endConcentration(item: Combatant) {
    item.concentrating = false;
    item.concChecks = [];
  }

  /** An attack resolves once; later outcomes must say they replace it */
  function resolvable(seq: number, override: boolean): boolean {
    const record = state.attacks.find((item) => item.seq === seq);
    return !!record && (record.outcome === 'pending') !== override;
  }

  function playerMayApply(event: PublicEvent, authorId: string | null): boolean {
    if (authorId === null) return false;
    if (event.t === 'attack') {
      const item = find(event.pid);
      return !!item?.characterId && authority.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'init') {
      const item = find(event.pid);
      return !!item?.characterId && authority.owners.get(item.characterId) === authorId && item.initiative === null;
    }
    if (event.t === 'cond' || event.t === 'conc' || event.t === 'concsave' || event.t === 'deathsave') {
      const item = find(event.pid);
      return !!item?.characterId && authority.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'pcstate') {
      const item = find(event.pid);
      return !!item?.characterId && authority.owners.get(item.characterId) === authorId;
    }
    if (event.t === 'turn') {
      const current = state.turn ? find(state.turn) : undefined;
      const next = nextTurn(state);
      return !!current?.characterId && authority.owners.get(current.characterId) === authorId && !!next && next.pid === event.pid && next.round === event.round;
    }
    return false;
  }
}
