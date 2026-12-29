/**
 * Whether the loot and Experience Points of a past fight are still to be
 * handed out (plan 20261221_plan_next_stage/02_interface_polish.md, phase 3):
 * the cards and the history say so to DM roles. Pure.
 */
import type { PastFight, PastLoot } from './pastFights';
import type { EncounterReport } from './report';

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

/** Null for a fight that gave nothing, and for one without a report: nobody knows what it gave */
export function pastReward(fight: Pick<PastFight, 'endedAt'>, report: Pick<EncounterReport, 'result' | 'fighters'> | undefined, loot: PastLoot | undefined): PastReward | null {
  if (loot) return { state: loot.skipped ? 'skipped' : 'given', at: loot.at };
  // Opponents nobody ever saw aren't in the report, a victory stands for them
  const beaten = report && (report.result === 'victory' || report.fighters.some((item) => item.kind !== 'pc' && item.side === 'enemies' && item.health === 'defeated'));
  if (!beaten) return null;
  return { state: Date.parse(fight.endedAt) < Date.parse(LOOT_NOTED_SINCE) ? 'untold' : 'open' };
}
