/**
 * What deriving the state of an encounter keeps while it goes through the
 * events (split from state.ts, fix plan
 * documentation/20261223_audit_2a_fixplan.md, S9), and the changes several
 * events share: turns, action economy, conditions and concentration. Only
 * deriveState (state.ts) and the fold*.ts files use it; every function here
 * changes the fold it is given.
 */
import type { ToggleCondition } from '../play/conditions';
import { applyHpChange, concentrationDc, type ActionCost, type ExtraCost, type HpChange } from './events';
import { emptyState, type Authority, type Combatant, type EncounterPause, type EncounterState, type PcEffect, type Roles, type TrackedResource } from './stateTypes';
import { turnOrder } from './turns';

export interface Fold {
  state: EncounterState;
  /** Today's roles and owners */
  authority: Authority;
  /** The order a DM role fixed */
  fixed: string[];
  /** Combatants that joined so far, for ties */
  joined: number;
  /** The one effect of each attack on a player character, by `<attack>:<target>` (S4) */
  attackEffects: Map<string, PcEffect>;
  /** Concentration checks owed with the damage that asked for them (S4) */
  checkSources: Map<string, { dc: number; source: number }[]>;
  /** How each combatant's concentration ended (S4) */
  lost: Map<string, { seq: number; source: number | null }>;
  /** The last damage each combatant took (S4) */
  lastHit: Map<string, number>;
  /** The event that started each combatant's concentration (S1: taking it back ends it) */
  concStart: Map<string, number>;
  /** Number of the event being applied */
  current: number;
  /** The recorded pauses in order, and how many of them the events have passed */
  pauses: readonly EncounterPause[];
  passed: number;
  /** The roles that count at this place of the events */
  acting: Roles;
}

export function startFold(authority: Authority): Fold {
  const pauses = [...(authority.pauses ?? [])].sort((a, b) => a.seq - b.seq);
  return {
    state: emptyState(),
    authority,
    fixed: [],
    joined: 0,
    attackEffects: new Map(),
    checkSources: new Map(),
    lost: new Map(),
    lastHit: new Map(),
    concStart: new Map(),
    current: 0,
    pauses,
    passed: 0,
    acting: pauses[0] ?? authority,
  };
}

export const find = (fold: Fold, pid: string): Combatant | undefined => fold.state.combatants.find((item) => item.pid === pid);

/** Also a player character taken out of the fight, for what was done to it before (`EncounterState.left`) */
export const findEver = (fold: Fold, pid: string): Combatant | undefined => find(fold, pid) ?? fold.state.left.findLast((item) => item.pid === pid);

export function reorder(fold: Fold): void {
  const { state } = fold;
  state.combatants = turnOrder(state.combatants, fold.fixed);
}

/** The character behind a combatant belongs to the author at this place of the events */
export function ownedBy(fold: Fold, item: Combatant | undefined, authorId: string | null): boolean {
  return !!item?.characterId && fold.acting.owners.get(item.characterId) === authorId;
}

/** The fight goes on after a pause: characters wait for their owners' reports, today's roles count */
export function resume(fold: Fold, pause: EncounterPause) {
  const { state } = fold;
  fold.passed++;
  fold.acting = fold.pauses[fold.passed] ?? fold.authority;
  const characters = state.combatants.filter((item) => item.kind === 'pc' && item.characterId);
  for (const item of characters) item.awaiting = true;
  state.pauses.push({
    seq: pause.seq,
    pausedAt: pause.pausedAt,
    resumedAt: pause.resumedAt,
    changes: characters.map((item) => ({ pid: item.pid, before: item.pc, after: null })),
    concentrating: state.combatants.filter((item) => item.concentrating).map((item) => item.pid),
  });
}

/** Start of a combatant's turn: Legendary Action uses return, spent Recharge abilities ask for their d6 */
export function startTurn(fold: Fold, pid: string, seq: number) {
  const { state } = fold;
  const item = find(fold, pid);
  if (!item) return;
  state.turns.push({ seq, pid, round: state.round });
  item.spent = [];
  item.dodging = false;
  for (const resource of item.resources) {
    if (resource.reset === 'turn' && resource.spent > 0) {
      resource.spent = 0;
      spentChanged(fold, item, resource, seq);
    }
    resource.due = resource.reset === 'recharge' && resource.spent > 0;
  }
}

/** An action without a cost is the action of the own turn, or a Reaction outside it */
export function spend(fold: Fold, pid: string, cost: ExtraCost | undefined): ActionCost | null {
  const item = find(fold, pid);
  if (!item) return null;
  const used: ActionCost = cost ?? (fold.state.turn === pid ? 'action' : 'reaction');
  if (!item.spent.includes(used)) item.spent.push(used);
  return used;
}

/** Conditions that end concentration (they include Incapacitated) */
export const INCAPACITATING: ReadonlySet<ToggleCondition> = new Set<ToggleCondition>(['incapacitated', 'paralyzed', 'petrified', 'stunned', 'unconscious']);

export function setCondition(fold: Fold, item: Combatant, condition: ToggleCondition, on: boolean, seq: number) {
  const { state } = fold;
  item.conditions = on ? [...new Set([...item.conditions, condition])] : item.conditions.filter((entry) => entry !== condition);
  if (on && INCAPACITATING.has(condition)) endConcentration(fold, item);
  state.conditionMarks.push({ seq, pid: item.pid, condition, on });
  if (item.kind === 'pc') {
    owe(fold, item, seq, { change: 'condition', condition, on });
  } else if (item.kind === 'npc') {
    state.npcEffects.push({ seq, pid: item.pid, change: 'condition', condition, on });
  }
}

/** What a new effect says of itself; whom it concerns and when it came to be adds `owe` */
type NewEffect<T = PcEffect> = T extends PcEffect ? Omit<T, 'seq' | 'pid' | 'born' | 'rev'> : never;

/** A change the owner's browser still has to book into the character's sheet (P6b) */
export function owe(fold: Fold, item: Combatant, seq: number, effect: NewEffect) {
  item.pendingHp++;
  fold.state.pcEffects.push({ seq, pid: item.pid, ...effect, born: seq, rev: seq });
}

/** Hit points of a creature: only DM roles' browsers know them, for everyone else they stay null */
export function changeCreatureHp(fold: Fold, item: Combatant, change: HpChange, amount: number, seq: number, critical = false) {
  item.hp = applyHpChange(item.hp, change, amount);
  // The maximum stays the NPC sheet's; only changes within it are booked
  if (item.kind === 'npc' && item.hp && change !== 'max') fold.state.npcEffects.push({ seq, pid: item.pid, change, amount, critical });
}

export function spentChanged(fold: Fold, item: Combatant, resource: TrackedResource, seq: number) {
  if (item.kind === 'npc') fold.state.npcEffects.push({ seq, pid: item.pid, change: 'spent', key: resource.key, spent: resource.spent });
}

/** A new concentration spell replaces the one before */
export function startConcentration(fold: Fold, pid: string) {
  const item = find(fold, pid);
  if (!item) return;
  fold.concStart.set(pid, fold.current);
  item.concentrating = true;
  item.concChecks = [];
  item.concBack = null;
  fold.lost.delete(pid);
  fold.checkSources.delete(pid);
}

/** Damage to a concentrating combatant asks for a Constitution save; 0 hit points end concentration. `source`: the attack or DM change that dealt the damage */
export function damaged(fold: Fold, item: Combatant, amount: number, source: number) {
  fold.lastHit.set(item.pid, source);
  if (!item.concentrating) return;
  if (item.hp && item.hp.hp === 0) {
    endConcentration(fold, item, source);
    return;
  }
  const dc = concentrationDc(amount);
  item.concChecks.push(dc);
  fold.checkSources.set(item.pid, [...(fold.checkSources.get(item.pid) ?? []), { dc, source }]);
}

/** `source`: the damage that ended it, so taking that damage back brings concentration back */
export function endConcentration(fold: Fold, item: Combatant, source: number | null = null) {
  if (item.concentrating) fold.lost.set(item.pid, { seq: fold.current, source });
  item.concentrating = false;
  item.concChecks = [];
  item.concBack = null;
  fold.checkSources.delete(item.pid);
}

/**
 * Damage taken back (S4): the concentration check it asked for is no
 * longer owed, and concentration it ended comes back; DM roles then check
 * the spell's effects (`concBack`)
 */
export function retract(fold: Fold, item: Combatant, source: number) {
  const sources = fold.checkSources.get(item.pid) ?? [];
  for (const check of sources.filter((entry) => entry.source === source)) {
    const index = item.concChecks.indexOf(check.dc);
    if (index >= 0) item.concChecks.splice(index, 1);
  }
  fold.checkSources.set(item.pid, sources.filter((entry) => entry.source !== source));
  const ended = fold.lost.get(item.pid);
  if (item.concentrating || !ended || ended.source !== source) return;
  fold.lost.delete(item.pid);
  item.concentrating = true;
  item.concBack = { at: fold.current, since: ended.seq };
}
