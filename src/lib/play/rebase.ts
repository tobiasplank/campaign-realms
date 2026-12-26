/**
 * Two devices changed the same play state: brings the changes made here onto
 * the state the other device stored. Different fields go together, hit
 * points as a difference; when both changed the same field, nobody can tell
 * what was meant and the member decides (null). Loaded only when the server
 * refused a save (src/components/play/usePlayState.ts).
 */
import type { SectionHandle } from '../characters/client';
import { applyPlayPatch, playPatch, type PlayMerge, type PlayPatch } from './requests';
import { parsePlayState, type CharacterPlayState } from './state';

const text = (value: unknown) => JSON.stringify(value);
const sameValue = (a: unknown, b: unknown) => text(a) === text(b);

/** Whether two states say the same, also when one was stored and read again */
export const samePlayState = (a: CharacterPlayState, b: CharacterPlayState): boolean => sameValue(parsePlayState(JSON.parse(text(a))), parsePlayState(JSON.parse(text(b))));

/** Hit points and what a fight has booked into them only make sense together */
const HIT_POINTS = ['damage', 'tempHp', 'tempMax', 'deathSaves', 'encounter', 'fights'] as const satisfies readonly (keyof CharacterPlayState)[];
/** Exhaustion counts the levels a pursuit cost among its own */
const EXHAUSTION = ['exhaustion', 'chased'] as const satisfies readonly (keyof CharacterPlayState)[];

type Key = keyof CharacterPlayState;
const changedKeys = (keys: readonly Key[], from: CharacterPlayState, to: CharacterPlayState) => keys.filter((key) => !sameValue(from[key], to[key]));

function takeKeys(onto: CharacterPlayState, keys: readonly Key[], from: CharacterPlayState): CharacterPlayState {
  const next: Record<string, unknown> = { ...onto };
  for (const key of keys) {
    if (from[key] === undefined) delete next[key];
    else next[key] = from[key];
  }
  return next as unknown as CharacterPlayState;
}

/** `theirs` with our hit points; null when both sides changed more than the damage, or the difference may be in both */
function withHitPoints(base: CharacterPlayState, mine: CharacterPlayState, theirs: CharacterPlayState, repeated: boolean): CharacterPlayState | null {
  const ours = changedKeys(HIT_POINTS, base, mine);
  const other = changedKeys(HIT_POINTS, base, theirs);
  if (ours.length === 0 || changedKeys(HIT_POINTS, mine, theirs).length === 0) return theirs;
  if (other.length === 0) return takeKeys(theirs, HIT_POINTS, mine);
  if (repeated) return null;
  const onlyDamage = (keys: readonly Key[]) => keys.length === 1 && keys[0] === 'damage';
  const damage = Math.max(0, theirs.damage + mine.damage - base.damage);
  // What a fight booked on one side stays as it was booked; the other side only healed or took damage by hand
  if (onlyDamage(ours)) return { ...theirs, damage };
  return onlyDamage(other) ? { ...takeKeys(theirs, HIT_POINTS, mine), damage } : null;
}

/** The slots of both sides, level by level; null when both spent or regained some of the same level */
function mergedSlots(base: readonly number[], mine: readonly number[], theirs: readonly number[]): number[] | null {
  const slots: number[] = [];
  for (let index = 0; index < theirs.length; index++) {
    if (mine[index] === base[index] || mine[index] === theirs[index]) slots.push(theirs[index]);
    else if (theirs[index] === base[index]) slots.push(mine[index]);
    else return null;
  }
  return slots;
}

/**
 * What `mine` changed since `base`, on top of `theirs`; null when both
 * changed the same field to different values. `repeated`: some of it came
 * from a DM role, whose request the other device may have applied too, so
 * hit points are not added up.
 */
export function rebasePlayState(base: CharacterPlayState, mine: CharacterPlayState, theirs: CharacterPlayState, repeated = false): CharacterPlayState | null {
  let onto = withHitPoints(base, mine, theirs, repeated);
  if (!onto) return null;
  if (changedKeys(EXHAUSTION, base, mine).length > 0 && changedKeys(EXHAUSTION, mine, theirs).length > 0) {
    if (changedKeys(EXHAUSTION, base, theirs).length > 0) return null;
    onto = takeKeys(onto, EXHAUSTION, mine);
  }
  const ours = playPatch(base, mine);
  const other = playPatch(base, theirs);
  const grouped: ReadonlySet<string> = new Set([...HIT_POINTS, ...EXHAUSTION]);
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(ours.patch)) {
    if (grouped.has(key) || sameValue(mine[key as Key], theirs[key as Key])) continue;
    if (key === 'spentSlots') {
      const slots = mergedSlots(base.spentSlots, mine.spentSlots, theirs.spentSlots);
      if (!slots) return null;
      patch[key] = slots;
    } else if (key in other.patch || key in other.merge) return null;
    else patch[key] = value;
  }
  const theirEntries: Record<string, Record<string, unknown> | undefined> = other.merge;
  for (const [key, entries] of Object.entries(ours.merge)) {
    if (sameValue(mine[key as Key], theirs[key as Key])) continue;
    if (key in other.patch) return null;
    const changed = theirEntries[key] ?? {};
    if (Object.entries(entries ?? {}).some(([entry, value]) => entry in changed && !sameValue(changed[entry], value))) return null;
  }
  return applyPlayPatch(onto, patch as PlayPatch, ours.merge satisfies PlayMerge);
}

/** What a page changed since the server last confirmed a save */
export interface LocalChanges<T = CharacterPlayState> {
  /** What the server held then */
  base: T;
  /** Saves since then without an answer: one of them may have arrived */
  unsure: readonly T[];
  repeated: () => boolean;
  handle: SectionHandle;
  /** Read when it is needed: more may change while the newest state loads */
  mine: () => T;
  normalize: (value: T) => T;
}

export interface CaughtUp<T = CharacterPlayState> {
  value: T;
  /** The newest state on the server */
  theirs: T;
  handle: SectionHandle;
  /** Nothing is left to store */
  stored: boolean;
}

/**
 * The changes of a page on top of what another device stored; 'current' when
 * nobody stored meanwhile (the save was refused for another reason), null when
 * it can't be told or the section has another key.
 */
export function catchUp(local: LocalChanges, newest: { value: CharacterPlayState; handle: SectionHandle }): CaughtUp | 'current' | null {
  if (newest.handle.keyVersion !== local.handle.keyVersion) return null;
  if (newest.handle.revision <= local.handle.revision) return 'current';
  const theirs = local.normalize(newest.value);
  // One of the page's own saves may have arrived although its answer didn't: then changes are measured from there
  const own = local.unsure.find((value) => samePlayState(value, theirs));
  if (own === undefined && local.unsure.length > 0 && newest.handle.revision !== local.handle.revision + 1) return null;
  const merged = rebasePlayState(own ?? local.base, local.mine(), theirs, local.repeated());
  if (!merged) return null;
  const value = local.normalize(merged);
  return { value, theirs, handle: newest.handle, stored: samePlayState(value, theirs) };
}
