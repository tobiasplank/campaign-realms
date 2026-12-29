/**
 * Whether the loot and Experience Points of a past fight are still to be
 * handed out (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3):
 * the cards and the history say so to DM roles. Pure.
 */
import type { PastFight, PastLoot } from './pastFights';
import type { EncounterReport, ReportFighter } from './report';

/**
 * Since then every distribution of a fight's loot is noted with the fight.
 * About earlier ones nobody can tell, so they are never called open.
 */
export const LOOT_NOTED_SINCE = '2026-12-28T00:00:00Z';

export type PastReward =
  | { state: 'open' }
  /** From before distributions were noted: it can be handed out, but nothing asks for it */
  | { state: 'untold' }
  | { state: 'given' | 'skipped'; at: string };

/** Whether a fight gave anything. Opponents nobody ever saw aren't in the report, a victory stands for them */
export const gaveReward = (result: EncounterReport['result'] | undefined, fighters: readonly Pick<ReportFighter, 'kind' | 'side' | 'health'>[]): boolean =>
  result === 'victory' || fighters.some((item) => item.kind !== 'pc' && item.side === 'enemies' && item.health === 'defeated');

/** Null for a fight that gave nothing, and for one without a report: nobody knows what it gave */
export function pastReward(fight: Pick<PastFight, 'endedAt'>, report: Pick<EncounterReport, 'result' | 'fighters'> | undefined, loot: PastLoot | undefined): PastReward | null {
  if (loot) return { state: loot.skipped ? 'skipped' : 'given', at: loot.at };
  if (!report || !gaveReward(report.result, report.fighters)) return null;
  return { state: Date.parse(fight.endedAt) < Date.parse(LOOT_NOTED_SINCE) ? 'untold' : 'open' };
}
