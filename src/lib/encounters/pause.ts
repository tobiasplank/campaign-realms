/**
 * What a pause leaves open and what changed during it (plan
 * 20261221_plan_next_stage/02_interface_polish.md, phase 4). Pure readings
 * of the derived state: nothing here is stored.
 */
import type { ToggleCondition } from '../play/conditions';
import { lastPause, type AttackRecord, type Combatant, type EncounterState, type Roles } from './state';

/** Something still to do before the turn is complete; it stays open during a pause */
export interface OpenItem {
  /** `damage`: roll the damage of a hit; `save`: roll a saving throw; `concentration`: roll to keep it; `decide`: a DM role decides the result */
  kind: 'damage' | 'save' | 'concentration' | 'decide';
  /** Who rolls; for `decide` who acted */
  pid: string;
}

function openKind(record: AttackRecord): OpenItem | null {
  if (record.outcome === 'pending') {
    if (record.kind === 'save' && record.save?.total === null) return { kind: 'save', pid: record.target };
    return { kind: 'decide', pid: record.pid };
  }
  return record.kind === 'attack' && record.later && !record.rolledLater && (record.outcome === 'hit' || record.outcome === 'half') ? { kind: 'damage', pid: record.pid } : null;
}

/** What is open, each kind once per combatant */
export function openItems(state: EncounterState): OpenItem[] {
  const present = new Set(state.combatants.map((item) => item.pid));
  const items = new Map<string, OpenItem>();
  const add = (item: OpenItem) => present.has(item.pid) && items.set(`${item.kind}:${item.pid}`, item);
  for (const record of state.attacks) {
    const item = openKind(record);
    if (item) add(item);
  }
  for (const item of state.combatants) if (item.concChecks.length > 0) add({ kind: 'concentration', pid: item.pid });
  return [...items.values()];
}

/** What is different about a character after the pause */
export interface SincePause {
  pid: string;
  /** Hit points before and after; null when they are the same */
  hp: { from: number; to: number } | null;
  gained: ToggleCondition[];
  lost: ToggleCondition[];
}

/** Changes of the characters whose owners reported since the last pause */
export function sincePause(state: Pick<EncounterState, 'pauses'>): SincePause[] {
  return (state.pauses.at(-1)?.changes ?? []).flatMap(({ pid, before, after }) => {
    if (!before || !after) return [];
    const hp = before.hp === after.hp ? null : { from: before.hp, to: after.hp };
    const gained = after.conditions.filter((condition) => !before.conditions.includes(condition));
    const lost = before.conditions.filter((condition) => !after.conditions.includes(condition));
    return hp || gained.length > 0 || lost.length > 0 ? [{ pid, hp, gained, lost }] : [];
  });
}

/** A character that no longer fits the group the fight began with */
export type GroupChange = { pid: string; why: 'left' | 'owner' | 'dead' };

/** The player character belongs to nobody in the campaign any more */
export const hasLeft = (item: Combatant, roles: Roles): boolean => item.kind === 'pc' && !!item.characterId && !roles.owners.has(item.characterId);

/** Characters that left, changed owners or died during the last pause (`before`: the roles when it began) */
export function groupChanges(state: EncounterState, before: Roles, now: Roles): GroupChange[] {
  const changes = new Map((state.pauses.at(-1)?.changes ?? []).map((item) => [item.pid, item]));
  return state.combatants.flatMap((item): GroupChange[] => {
    if (item.kind !== 'pc' || !item.characterId || !changes.has(item.pid)) return [];
    if (hasLeft(item, now)) return [{ pid: item.pid, why: 'left' }];
    const change = changes.get(item.pid)!;
    if (change.after?.dead && !change.before?.dead) return [{ pid: item.pid, why: 'dead' }];
    const owner = before.owners.get(item.characterId);
    return owner !== undefined && owner !== now.owners.get(item.characterId) ? [{ pid: item.pid, why: 'owner' }] : [];
  });
}

/** What a player character took before the last pause is final: DM roles set its hit points instead */
export function settledBeforePause(state: Pick<EncounterState, 'pcEffects' | 'pauses'>, record: Pick<AttackRecord, 'seq' | 'target'>): boolean {
  const pause = lastPause(state);
  return pause > 0 && state.pcEffects.some((effect) => effect.attack && effect.seq === record.seq && effect.pid === record.target && effect.born <= pause);
}

/** A paused fight shows how old it is from this age on */
const OLD_PAUSE_MS = 90 * 24 * 3600 * 1000;
export const isOldPause = (pausedAt: string, now: number): boolean => now - Date.parse(pausedAt) >= OLD_PAUSE_MS;

/** The pill on other pages reminds of a pause this long; afterwards the encounters page shows it */
const RECENT_PAUSE_MS = 12 * 3600 * 1000;
export const isRecentPause = (pausedAt: string, now: number): boolean => now - Date.parse(pausedAt) < RECENT_PAUSE_MS;
