/**
 * Target choice of encounter actions (plan
 * 20261215_plan_session_one_feedback.md, S0, B3): nothing is chosen for the
 * actor; a player picks every target on purpose. The actor's last target is
 * offered as a quick choice, never preselected.
 */
import type { EncounterState } from './state';

/** The chosen targets that may receive the action; no choice means none */
export function actionTargets(chosen: readonly string[] | null, pool: readonly string[]): string[] {
  return (chosen ?? []).filter((pid) => pool.includes(pid));
}

/**
 * The target of the actor's latest action that may receive this one: still
 * in the pool and not defeated. Taken-back actions don't count.
 */
export function lastTargetOf(state: Pick<EncounterState, 'attacks' | 'combatants'>, actor: string, pool: readonly string[]): string | null {
  for (let index = state.attacks.length - 1; index >= 0; index--) {
    const record = state.attacks[index];
    if (record.pid !== actor || record.outcome === 'void') continue;
    const target = state.combatants.find((item) => item.pid === record.target);
    if (!target || target.health === 'defeated' || !pool.includes(target.pid)) continue;
    return target.pid;
  }
  return null;
}
