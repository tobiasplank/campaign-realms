/**
 * The Experience Points of a fight (encounter overhaul, phase E2; plan G7):
 * the planned total, else the sum over the opponents. What the defeated leave
 * behind is worked out in fightReward.ts, which only the end of a fight loads.
 */
import type { RewardPlan } from './events';
import type { DefeatedOpponent } from './lootGenerator';
import { campOf, type LootLine, type PreparedParticipant } from './prepared';

/** Stat block facts of an opponent */
export interface OpponentFacts extends DefeatedOpponent {
  /** Gear of the stat block as items */
  gear: LootLine[];
}

/** Facts key of a participant: `srd:<slug>` or `creature:<id>` */
export const factsKey = (participant: Pick<PreparedParticipant, 'source' | 'ref'>): string | null =>
  participant.source === 'srd' || participant.source === 'creature' ? `${participant.source}:${participant.ref}` : null;

/** Opponents with loot and XP: monsters, creatures and NPCs on the other side */
export const opponentGroups = (participants: readonly PreparedParticipant[]) =>
  participants.filter((item) => campOf(item.side) === 'foe' && item.source !== 'pc' && item.source !== 'party');

/** XP of all opponents: overrides first, then the stat blocks */
export function opponentsXp(participants: readonly PreparedParticipant[], facts: ReadonlyMap<string, Pick<OpponentFacts, 'xp'>>): number {
  return opponentGroups(participants).reduce((sum, item) => {
    const key = factsKey(item);
    return sum + (item.xp ?? (key ? (facts.get(key)?.xp ?? 0) : 0)) * item.count;
  }, 0);
}

export interface DefeatedCombatant {
  pid: string;
  /** `srd:<slug>` or `creature:<id>`; null for NPCs */
  source: string | null;
}

/**
 * Experience Points of a won fight: the plan's total when the DM fixed one,
 * else each defeated opponent's group XP or its own (end screen and
 * distribution, plan G7).
 */
export function rewardXp(input: { defeated: readonly DefeatedCombatant[]; plan: RewardPlan | null; facts: (source: string) => OpponentFacts | null }): number {
  if (input.plan?.xp !== undefined) return input.plan.xp;
  const groupOf = new Map((input.plan?.groups ?? []).flatMap((group) => group.pids.map((pid) => [pid, group] as const)));
  return input.defeated.reduce((sum, combatant) => sum + (groupOf.get(combatant.pid)?.xp ?? (combatant.source ? input.facts(combatant.source)?.xp : undefined) ?? 0), 0);
}
