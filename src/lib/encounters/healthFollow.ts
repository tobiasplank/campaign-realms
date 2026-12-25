/**
 * Which changes of hit points still need the players' description of a
 * creature brought in line (plan
 * documentation/20261221_plan_next_stage/05_pursuits_and_factions.md, phase
 * 4). Damage that takes effect with its own event (effects, damage rolled
 * after the hit, a run past a complication) carries no hit points, so a DM
 * role's browser sends the description afterwards.
 */
import type { EncounterEvent } from './events';
import type { EncounterState } from './stateTypes';

export interface HealthChange {
  key: string;
  pid: string;
  seq: number;
}

/** Damage and healing that took effect at once, or was taken back */
export function healthChanges(state: Pick<EncounterState, 'attacks' | 'chaseMarks'>): HealthChange[] {
  return [
    ...state.attacks
      .filter((record) => record.withdrawn || ((record.kind === 'effect' || record.rolledLater) && (record.outcome === 'hit' || record.outcome === 'half') && record.applied > 0))
      .map(({ seq, target, withdrawn }) => ({ key: `${seq}:${target}${withdrawn ? ':back' : ''}`, pid: target, seq })),
    ...state.chaseMarks.flatMap((mark) => (mark.kind === 'run' && mark.run.past.some((entry) => entry.harm) ? [{ key: `${mark.seq}:${mark.run.pid}`, pid: mark.run.pid, seq: mark.seq }] : [])),
  ];
}

/**
 * For a window that just opened: changes no description came after, because
 * the only DM window closed in between. A description a DM role chose
 * later stays as it is.
 */
export function missedChanges(changes: readonly HealthChange[], events: readonly EncounterEvent[], accepted: readonly number[]): HealthChange[] {
  if (changes.length === 0) return [];
  const counts = new Set(accepted);
  const described = new Map<string, number>();
  for (const { seq, event } of events) if (event.t === 'health' && counts.has(seq)) described.set(event.pid, Math.max(described.get(event.pid) ?? 0, seq));
  return changes.filter(({ pid, seq }) => (described.get(pid) ?? 0) < seq);
}
