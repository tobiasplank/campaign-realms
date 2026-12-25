/**
 * What a won fight yields (encounter overhaul, phase E2): the loot each
 * defeated opponent carries (the planned lines, else the gear of its stat
 * block), the extra loot of the encounter, the generator's share in
 * automatic mode, and the XP (the planned total, else the sum over the
 * defeated). The result goes to the distribution, where DM roles confirm
 * and may trim it before anything reaches the players.
 */
import type { LootItem } from '../items/loot';
import { lootCondition, mergeLoot } from '../items/loot';
import type { ConditionStage } from '../items/conditions';
import type { RewardPlan } from './events';
import type { AttackRecord } from './state';
import { wearPoints } from '../rules/srd521/durability';
import { generateLoot, type DefeatedOpponent, type PoolItem } from './lootGenerator';
import { campOf, type LootLine, type PreparedParticipant } from './prepared';
import { rollTrinket } from './trinketRoll';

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

export interface RewardInput {
  defeated: readonly DefeatedCombatant[];
  plan: RewardPlan | null;
  facts: (source: string) => OpponentFacts | null;
  /** Item condition stages in force; empty while the house rule is off */
  stages: readonly ConditionStage[];
  /** Armor of the defeated is worn harder */
  isArmor: (ref: string) => boolean;
  pool: readonly PoolItem[];
  random: () => number;
  /** Automatic wear (phase E5): the fight's actions and what the items take */
  wear?: WearInput;
}

/** What automatic wear needs: the actions of the fight and the items' durability */
export interface WearInput {
  attacks: readonly AttackRecord[];
  /** Uses per stage, null when the item doesn't wear */
  durability: (ref: string) => number | null;
  /** Name of a weapon item as attacks carry it (stat block actions are named after the weapon); null for other items */
  weaponName: (ref: string) => string | null;
}

/** Name for matching: without "(Recharge 5-6)" or similar notes, lower case */
const plainName = (name: string) => name.replace(/\s*\([^)]*\)\s*/g, ' ').trim().toLowerCase();

/**
 * Wear points an opponent's item took in the fight (house rule, durability.ts):
 * a weapon counts every attack made with it (a natural 1 three times), armor
 * and Shields count every hit taken (a critical hit three times).
 */
export function wearPointsOf(pid: string, ref: string, armor: boolean, wear: WearInput): number {
  if (armor) {
    return wear.attacks
      .filter((record) => record.kind === 'attack' && record.target === pid && (record.outcome === 'hit' || record.outcome === 'half'))
      .reduce((sum, record) => sum + wearPoints(record.critical), 0);
  }
  const weapon = wear.weaponName(ref);
  if (!weapon) return 0;
  const name = plainName(weapon);
  return wear.attacks.filter((record) => record.kind === 'attack' && record.pid === pid && plainName(record.name) === name).reduce((sum, record) => sum + wearPoints(record.natural === 1), 0);
}

/** The stage after wear: one stage worse for every full durability's worth of points */
export function wornStage(stages: readonly ConditionStage[], start: string, points: number, durability: number | null): string {
  if (!durability || points < durability) return start;
  const index = stages.findIndex((stage) => stage.id === start);
  if (index === -1) return start;
  return stages[Math.min(stages.length - 1, index + Math.floor(points / durability))].id;
}

export interface Reward {
  xp: number;
  items: LootItem[];
  coins: Record<string, number>;
  /** Number on the SRD Trinkets table (automatic mode, one in four fights) */
  trinket?: number;
}

/**
 * Experience Points of a won fight: the plan's total when the DM fixed one,
 * else each defeated opponent's group XP or its own (end screen and
 * distribution, plan G7).
 */
export function rewardXp(input: Pick<RewardInput, 'defeated' | 'plan' | 'facts'>): number {
  if (input.plan?.xp !== undefined) return input.plan.xp;
  const groupOf = new Map((input.plan?.groups ?? []).flatMap((group) => group.pids.map((pid) => [pid, group] as const)));
  return input.defeated.reduce((sum, combatant) => sum + (groupOf.get(combatant.pid)?.xp ?? (combatant.source ? input.facts(combatant.source)?.xp : undefined) ?? 0), 0);
}

export function computeReward(input: RewardInput): Reward {
  const { plan, stages, random } = input;
  const groupOf = new Map((plan?.groups ?? []).flatMap((group) => group.pids.map((pid) => [pid, group] as const)));
  const items: LootItem[] = [];
  const coins: Record<string, number> = { ...(plan?.coins ?? {}) };
  const generatorInput: DefeatedOpponent[] = [];

  for (const combatant of input.defeated) {
    const group = groupOf.get(combatant.pid);
    const facts = combatant.source ? input.facts(combatant.source) : null;
    if (facts) generatorInput.push(facts);
    for (const line of group?.loot ?? facts?.gear ?? []) {
      const armor = input.isArmor(line.ref);
      // Only the piece in use wears (the first of a line)
      const points = input.wear ? wearPointsOf(combatant.pid, line.ref, armor, input.wear) : 0;
      // Every piece gets its own stage unless the DM chose one
      for (let piece = 0; piece < line.quantity; piece++) {
        const stage = line.condition ? null : lootCondition(stages, random, armor);
        const start = line.condition ?? stage?.id;
        const condition = start && piece === 0 && points > 0 && input.wear ? wornStage(stages, start, points, input.wear.durability(line.ref)) : start;
        items.push({ ref: line.ref, quantity: 1, ...(condition ? { condition } : {}) });
      }
    }
  }
  items.push(...(plan?.items ?? []).map((line) => ({ ...line })));

  let trinket: number | null = null;
  if ((plan?.mode ?? 'auto') === 'auto' && generatorInput.length > 0) {
    const generated = generateLoot(generatorInput, input.pool, random);
    for (const [coin, amount] of Object.entries(generated.coins)) if (amount) coins[coin] = (coins[coin] ?? 0) + amount;
    items.push(...generated.items);
    trinket = rollTrinket(random);
  }
  return { xp: rewardXp(input), items: mergeLoot(items), coins, ...(trinket ? { trinket } : {}) };
}
