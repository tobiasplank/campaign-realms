/**
 * Two members changed the play state of the same NPC with a stat block: brings
 * the changes made here onto the state the other one stored, as
 * `rebasePlayState` does for characters and NPCs with class levels
 * (src/lib/play/rebase.ts; plan 20261229_plan_npc_like_characters.md, section
 * 6). Loaded only when a page has to take something over (`newestNpcState.ts`).
 */
import type { SectionHandle } from '../characters/client';
import { added, AMOUNTS, bookedAlike, catchUpWith, withHitPoints, type CaughtUp, type LocalChanges } from '../play/rebase';
import { isObject } from '../validate';
import { LEGENDARY_LIMIT, parseNpcStatBlockPlay, USED_LIMITS, type NpcStatBlockPlay } from './statBlock';

const text = (value: unknown) => JSON.stringify(value);
const sameValue = (a: unknown, b: unknown) => text(a) === text(b);

/** Whether two states say the same, also when one was stored and read again */
export const sameStatBlockPlay = (a: NpcStatBlockPlay, b: NpcStatBlockPlay): boolean => sameValue(parseNpcStatBlockPlay(JSON.parse(text(a))), parseNpcStatBlockPlay(JSON.parse(text(b))));

/** Merged by their own rules below */
const DONE: ReadonlySet<string> = new Set(['version', 'kind', 'damage', 'tempHp', 'tempMax', 'encounter', 'fights', 'legendaryActions', 'legendaryResistances', 'used'] satisfies (keyof NpcStatBlockPlay)[]);

/** `theirs` with the entries `mine` changed; null when both changed the same one differently */
function withEntries(base: Record<string, unknown>, mine: Record<string, unknown>, theirs: Record<string, unknown>, agree: (a: unknown, b: unknown) => boolean): Record<string, unknown> | null {
  const next = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (sameValue(base[key], mine[key])) continue;
    if (!sameValue(base[key], theirs[key]) && !agree(mine[key], theirs[key])) return null;
    if (mine[key] === undefined) delete next[key];
    else next[key] = mine[key];
  }
  return next;
}

/** What `mine` changed since `base`, on top of `theirs`; null when nobody can tell how both go together. The last two as in `rebasePlayState` */
export function rebaseStatBlockPlay(base: NpcStatBlockPlay, mine: NpcStatBlockPlay, theirs: NpcStatBlockPlay, repeated = false, forgotten = false): NpcStatBlockPlay | null {
  const once = repeated || bookedAlike(base, mine, theirs);
  const hurt = withHitPoints(base, mine, theirs, once, forgotten);
  const legendaryActions = added(base.legendaryActions ?? 0, mine.legendaryActions ?? 0, theirs.legendaryActions ?? 0, repeated);
  const legendaryResistances = added(base.legendaryResistances ?? 0, mine.legendaryResistances ?? 0, theirs.legendaryResistances ?? 0, repeated);
  if (!hurt || legendaryActions === null || legendaryResistances === null) return null;
  const used: Record<string, number> = {};
  for (const key of new Set([...Object.keys(theirs.used ?? {}), ...Object.keys(mine.used ?? {})])) {
    const spent = added(base.used?.[key] ?? 0, mine.used?.[key] ?? 0, theirs.used?.[key] ?? 0, repeated);
    if (spent === null) return null;
    if (spent > 0) used[key] = Math.min(spent, key.startsWith('item:') ? USED_LIMITS.item : LEGENDARY_LIMIT);
  }
  const next: Record<string, unknown> = { ...hurt, legendaryActions: Math.min(legendaryActions, LEGENDARY_LIMIT), legendaryResistances: Math.min(legendaryResistances, LEGENDARY_LIMIT), used };
  const [was, now, other]: Record<string, unknown>[] = [{ ...base }, { ...mine }, { ...theirs }];
  for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
    if (DONE.has(key) || sameValue(was[key], now[key])) continue;
    const agree = (a: unknown, b: unknown) => sameValue(a, b) && (once || !AMOUNTS.has(key));
    if (sameValue(was[key], other[key]) || agree(now[key], other[key])) {
      next[key] = now[key];
      continue;
    }
    // An absent map is an empty one; anything else has no parts to put together
    const [from, to, onto] = [was[key], now[key], other[key]].map((value) => (value === undefined ? {} : isObject(value) ? value : null));
    const entries = from && to && onto && withEntries(from, to, onto, agree);
    if (!entries) return null;
    next[key] = Object.keys(entries).length > 0 || key === 'equipped' ? entries : undefined;
  }
  // Nothing spent leaves no field behind
  if (next.legendaryActions === 0) delete next.legendaryActions;
  if (next.legendaryResistances === 0) delete next.legendaryResistances;
  if (Object.keys(used).length === 0) delete next.used;
  return parseNpcStatBlockPlay(JSON.parse(text(next)));
}

export const catchUpStatBlock = (local: LocalChanges<NpcStatBlockPlay>, newest: { value: NpcStatBlockPlay; handle: SectionHandle }): CaughtUp<NpcStatBlockPlay> | 'current' | null =>
  catchUpWith(sameStatBlockPlay, rebaseStatBlockPlay, local, newest);
