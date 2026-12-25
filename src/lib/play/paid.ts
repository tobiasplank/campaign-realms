/**
 * What an action in a fight cost the owner's play state (plan
 * documentation/20261215_plan_session_one_feedback.md, S1: players take back
 * their own last action). The action's event names it, so the owner's
 * browser gives exactly that back when the action is taken back: a spell
 * slot, a Pact Magic slot, or uses of a counter (free casts, item charges,
 * limited features). Every reader of a fight parses it, so this file stays
 * without the play state itself; `refundPaid` (`state.ts`) gives it back.
 */
import { hasOnly, isInt, isObject, isText } from '../validate';
import type { CastOption } from './spellbook';

export type ActionPaid = { kind: 'slot'; level: number } | { kind: 'pact' } | { kind: 'use'; key: string; count: number };

/** Spell slots have levels 1 to 9 */
export const SPELL_LEVELS = 9;

const PAID_KEY_MAX = 200;
/** As many as the largest pool holds (Lay On Hands at Paladin level 20) */
const PAID_COUNT_MAX = 100;

/** What casting with an option spends; nothing for casts at will */
export function paidForCast(option: CastOption): ActionPaid | null {
  if (option.kind === 'at-will') return null;
  if (option.kind === 'item') return option.cost > 0 ? { kind: 'use', key: option.key, count: option.cost } : null;
  if (option.kind === 'free') return { kind: 'use', key: option.key, count: 1 };
  if (option.kind === 'pact') return { kind: 'pact' };
  return { kind: 'slot', level: option.level };
}

/** Uses of a limited feature: one (Second Wind, Rage, ...), or points of a pool (Lay On Hands) */
export const paidForUse = (key: string, count = 1): ActionPaid => ({ kind: 'use', key, count });

/** Strict parser of a stored cost (only known keys, levels and counts) */
export function parseActionPaid(value: unknown): ActionPaid | null {
  if (!isObject(value)) return null;
  if (value.kind === 'slot') return hasOnly(value, ['kind', 'level']) && isInt(value.level, 1, SPELL_LEVELS) ? { kind: 'slot', level: value.level } : null;
  if (value.kind === 'pact') return hasOnly(value, ['kind']) ? { kind: 'pact' } : null;
  if (value.kind === 'use') {
    return hasOnly(value, ['kind', 'key', 'count']) && isText(value.key, PAID_KEY_MAX) && isInt(value.count, 1, PAID_COUNT_MAX) ? { kind: 'use', key: value.key, count: value.count } : null;
  }
  return null;
}
