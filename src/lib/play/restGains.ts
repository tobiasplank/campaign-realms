/**
 * What a rest brought back, for the window after it and for the preview of a
 * Short Rest (redesign, stage 6): the difference between two play states of
 * one character, so it holds for every rule a rest follows.
 */
import { currentHp, lastingExhaustion, spentHitDice, spentUses, type CharacterPlayState, type PlayLimits } from './state';

/** Slots, uses or Hit Dice that came back: `left` of `max` are there now */
export type RestGain = { gained: number; left: number; max: number } & (
  | { kind: 'slots'; level: number }
  | { kind: 'pact'; level: number }
  | { kind: 'use'; key: string }
  | { kind: 'hit-dice'; die: number }
);

export interface RestGains {
  /** Hit points before and now */
  hp: { before: number; now: number };
  /** Temporary hit points the rest gave */
  tempHp: number;
  rows: RestGain[];
  /** Exhaustion levels, when the rest changed them */
  exhaustion: { before: number; now: number } | null;
}

export function restGains(before: CharacterPlayState, now: CharacterPlayState, limits: PlayLimits): RestGains {
  const rows: RestGain[] = [];
  const add = (max: number, spentBefore: number, spentNow: number, what: { kind: 'slots' | 'pact'; level: number } | { kind: 'use'; key: string } | { kind: 'hit-dice'; die: number }) => {
    const gained = Math.min(max, spentBefore) - Math.min(max, spentNow);
    if (gained > 0) rows.push({ ...what, gained, left: max - Math.min(max, spentNow), max });
  };
  limits.slots.forEach((max, index) => add(max, before.spentSlots[index] ?? 0, now.spentSlots[index] ?? 0, { kind: 'slots', level: index + 1 }));
  if (limits.pact) add(limits.pact.count, before.spentPact, now.spentPact, { kind: 'pact', level: limits.pact.level });
  for (const use of limits.uses) add(use.max, spentUses(before, use.key), spentUses(now, use.key), { kind: 'use', key: use.key });
  for (const { die, count } of limits.hitDice) add(count, spentHitDice(before, die), spentHitDice(now, die), { kind: 'hit-dice', die });
  const levels = { before: lastingExhaustion(before), now: lastingExhaustion(now) };
  return {
    hp: { before: currentHp(before, limits), now: currentHp(now, limits) },
    tempHp: Math.max(0, now.tempHp - before.tempHp),
    rows,
    exhaustion: levels.before === levels.now ? null : levels,
  };
}
