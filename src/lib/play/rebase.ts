/**
 * Two devices changed the same play state: brings the changes made here onto
 * the state the other device stored. Different fields go together, what is
 * spent (hit points, slots, uses, Hit Dice) adds up. Where both changed the
 * same field and nobody can tell what was meant, the member decides (null).
 * Loaded only when the server refused a save
 * (src/components/play/usePlayState.ts).
 */
import type { SectionHandle } from '../characters/client';
import { applyPlayPatch, playPatch, type PlayMerge, type PlayPatch } from './requests';
import { parsePlayState, type CharacterPlayState } from './state';

const text = (value: unknown) => JSON.stringify(value);
const sameValue = (a: unknown, b: unknown) => text(a) === text(b);

/** Whether two states say the same, also when one was stored and read again */
export const samePlayState = (a: CharacterPlayState, b: CharacterPlayState): boolean => sameValue(parsePlayState(JSON.parse(text(a))), parsePlayState(JSON.parse(text(b))));

/**
 * Hit points and what a fight has booked into them only make sense together.
 * So does `trackers`, the maximum they were counted on: `catchUp` brings both
 * sides to the same one first, and the sum goes on top of theirs, which may
 * know a newer sheet. Only a change from a DM role can bring a newer one here
 * than this device has (`countsAnew`): then ours stays with the damage
 */
const HIT_POINTS = ['damage', 'tempHp', 'tempMax', 'deathSaves', 'encounter', 'fights'] as const satisfies readonly (keyof CharacterPlayState)[];
/** Exhaustion counts the levels a pursuit cost among its own */
const EXHAUSTION = ['exhaustion', 'chased'] as const satisfies readonly (keyof CharacterPlayState)[];

/** The hit points of a play state: a character's, or those of an NPC with a stat block, which never dies by Death Saving Throws */
export type HitPointsPlay = Pick<CharacterPlayState, 'damage' | 'tempHp' | 'tempMax' | 'encounter' | 'fights'> & Partial<Pick<CharacterPlayState, 'deathSaves' | 'trackers'>>;

type Key = keyof CharacterPlayState;
const changedKeys = <K extends string>(keys: readonly K[], from: Partial<Record<K, unknown>>, to: Partial<Record<K, unknown>>) => keys.filter((key) => !sameValue(from[key], to[key]));

function takeKeys<T extends object, K extends string>(onto: T, keys: readonly K[], from: Partial<Record<K, unknown>>): T {
  const next: Partial<Record<string, unknown>> = Object.assign({}, onto);
  for (const key of keys) {
    if (from[key] === undefined) delete next[key];
    else next[key] = from[key];
  }
  return next as unknown as T;
}

/** Amounts spent: every change is one of its own, also when both sides end at the same number */
const SPENT_BY_ENTRY = ['spentHitDice', 'spentUses'] as const satisfies readonly Key[];
/** Amounts that don't add up: when both sides end at the same number, it may still have happened twice */
export const AMOUNTS: ReadonlySet<string> = new Set(['companions', 'summons', 'doses', 'liquids', 'stowedFuel', 'sustenance', 'wear'] satisfies Key[]);

/** Both sides' changes of an amount; null when the same change may stand in both */
export function added(base: number, mine: number, theirs: number, repeated: boolean): number | null {
  if (mine === base) return theirs;
  if (theirs === base) return mine;
  if (repeated) return mine === theirs ? theirs : null;
  return Math.max(0, theirs + mine - base);
}

/** Both devices booked the same events of a fight: what these changed is the same change */
export const bookedAlike = (base: HitPointsPlay, mine: HitPointsPlay, theirs: HitPointsPlay) =>
  changedKeys(['encounter', 'fights'], base, mine).length > 0 && changedKeys(['encounter', 'fights'], mine, theirs).length === 0;

/** Our damage was counted on the maximum of a newer sheet than the other device's */
const countsAnew = (base: HitPointsPlay, mine: HitPointsPlay, theirs: HitPointsPlay) =>
  mine.trackers !== undefined && mine.trackers.sheet > Math.max(base.trackers?.sheet ?? -1, theirs.trackers?.sheet ?? -1);

/** The fights a state has booked something of */
const bookedFights = ({ encounter, fights = [] }: HitPointsPlay): string[] => [...(encounter ? [encounter.id] : []), ...fights.map((item) => item.id)];

/**
 * `theirs` with our hit points; null when nobody can tell how they go together. `once`: the same change may stand in
 * both. `forgotten`: the other device may have booked a fight and taken its marker away again (`withoutFights`)
 */
export function withHitPoints<T extends HitPointsPlay>(base: T, mine: T, theirs: T, once: boolean, forgotten: boolean): T | null {
  const anew = countsAnew(base, mine, theirs);
  // The same number on another maximum is another damage
  const ours = HIT_POINTS.filter((key) => (anew && key === 'damage') || !sameValue(base[key], mine[key]));
  const other = changedKeys(HIT_POINTS, base, theirs);
  /** Theirs, with the maximum the damage counts on now */
  const onto = anew ? { ...theirs, trackers: mine.trackers } : theirs;
  if (ours.length === 0) return theirs;
  const onlyDamage = (keys: readonly Key[]) => keys.length === 1 && keys[0] === 'damage';
  // A fight booked here for the first time: without its marker its damage looks like damage by hand there, and healed
  // again like nothing at all. A fight `base` knows already shows there by its marker, changed or not
  if (forgotten && (other.length === 0 || onlyDamage(other)) && bookedFights(mine).some((id) => !bookedFights(base).includes(id))) return null;
  if (other.length === 0) return takeKeys(onto, HIT_POINTS, mine);
  if (once) return !anew && changedKeys(HIT_POINTS, mine, theirs).length === 0 ? theirs : null;
  // Healing ends dying, so its order with a Death Saving Throw counts
  if (ours.includes('deathSaves') || other.includes('deathSaves')) return null;
  const damage = Math.max(0, theirs.damage + mine.damage - base.damage);
  // What a fight booked on one side stays as it was booked; the other side only healed or took damage by hand
  if (onlyDamage(ours)) return { ...onto, damage };
  return onlyDamage(other) ? { ...takeKeys(onto, HIT_POINTS, mine), damage } : null;
}

/** `onto` with the slots, Hit Dice and uses both sides spent or got back */
function withSpent(onto: CharacterPlayState, base: CharacterPlayState, mine: CharacterPlayState, theirs: CharacterPlayState, repeated: boolean): CharacterPlayState | null {
  const slots = theirs.spentSlots.map((spent, index) => added(base.spentSlots[index], mine.spentSlots[index], spent, repeated));
  const pact = added(base.spentPact, mine.spentPact, theirs.spentPact, repeated);
  if (pact === null || !slots.every((spent) => spent !== null)) return null;
  const next = { ...onto, spentSlots: slots, spentPact: pact };
  for (const key of SPENT_BY_ENTRY) {
    const entries: Record<string, number> = {};
    for (const entry of new Set([...Object.keys(theirs[key]), ...Object.keys(mine[key])])) {
      const spent = added(base[key][entry] ?? 0, mine[key][entry] ?? 0, theirs[key][entry] ?? 0, repeated);
      if (spent === null) return null;
      if (spent > 0) entries[entry] = spent;
    }
    next[key] = entries;
  }
  return next;
}

/**
 * What `mine` changed since `base`, on top of `theirs`; null when nobody can
 * tell how both go together. `repeated`: some of it came from a DM role,
 * whose request the other device may have applied too, so nothing is added up
 * and the same value on both sides is the same change. `forgotten`: the other
 * device stored more than once, so it may have booked a fight and forgotten it.
 */
export function rebasePlayState(base: CharacterPlayState, mine: CharacterPlayState, theirs: CharacterPlayState, repeated = false, forgotten = false): CharacterPlayState | null {
  const once = repeated || bookedAlike(base, mine, theirs);
  const hurt = withHitPoints(base, mine, theirs, once, forgotten);
  let onto = hurt && withSpent(hurt, base, mine, theirs, repeated);
  if (!onto) return null;
  if (changedKeys(EXHAUSTION, base, mine).length > 0) {
    if (changedKeys(EXHAUSTION, base, theirs).length === 0) onto = takeKeys(onto, EXHAUSTION, mine);
    else if (!once || changedKeys(EXHAUSTION, mine, theirs).length > 0) return null;
  }
  const ours = playPatch(base, mine);
  const other = playPatch(base, theirs);
  const done: ReadonlySet<string> = new Set([...HIT_POINTS, 'trackers', ...EXHAUSTION, ...SPENT_BY_ENTRY, 'spentSlots', 'spentPact'] satisfies Key[]);
  /** Both sides changed it: only the same value goes on, and only where that can't mean twice */
  const agree = (key: string, a: unknown, b: unknown) => sameValue(a, b) && (once || !AMOUNTS.has(key));
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(ours.patch)) {
    if (done.has(key)) continue;
    if ((key in other.patch || key in other.merge) && !agree(key, mine[key as Key], theirs[key as Key])) return null;
    patch[key] = value;
  }
  const merge: Record<string, Record<string, unknown>> = {};
  const theirEntries: Record<string, Record<string, unknown> | undefined> = other.merge;
  for (const [key, entries] of Object.entries(ours.merge)) {
    if (done.has(key) || !entries) continue;
    if (key in other.patch) return null;
    const changed = theirEntries[key] ?? {};
    // What the sheet said goes along with the choice it was noted for, and says nothing against one
    if (key === 'restBase') {
      merge[key] = Object.fromEntries(Object.entries(entries).filter(([slot]) => !(slot in changed) || slot in (ours.merge.restChoices ?? {})));
      continue;
    }
    if (Object.entries(entries).some(([entry, value]) => entry in changed && !agree(key, changed[entry], value))) return null;
    merge[key] = entries;
  }
  return applyPlayPatch(onto, patch as PlayPatch, merge satisfies PlayMerge);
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
export const catchUp = (local: LocalChanges, newest: { value: CharacterPlayState; handle: SectionHandle }) => catchUpWith(samePlayState, rebasePlayState, local, newest);

/** The same for a play state of any kind: how two of them compare, and how changes go on top (`rebasePlayState`) */
export function catchUpWith<T>(
  same: (a: T, b: T) => boolean,
  rebase: (base: T, mine: T, theirs: T, repeated: boolean, forgotten: boolean) => T | null,
  local: LocalChanges<T>,
  newest: { value: T; handle: SectionHandle },
): CaughtUp<T> | 'current' | null {
  if (newest.handle.keyVersion !== local.handle.keyVersion) return null;
  if (newest.handle.revision <= local.handle.revision) return 'current';
  const theirs = local.normalize(newest.value);
  // The sheet may have changed since either was kept: hit points add up only when all are counted on the same maximum
  const [base, mine] = [local.base, local.mine()].map(local.normalize);
  const unsure = local.unsure.map(local.normalize);
  // Nothing was changed here, only fitted to the sheet: whatever the other devices did counts
  if ([mine, ...unsure].every((value) => same(base, value))) return { value: theirs, theirs, handle: newest.handle, stored: true };
  // One of the page's own saves may have arrived although its answer didn't: then changes are measured from there
  const own = unsure.find((value) => same(value, theirs));
  if (own === undefined && unsure.length > 0 && newest.handle.revision !== local.handle.revision + 1) return null;
  // A marker goes only after the booking was stored, so with a save of its own
  const merged = rebase(own ?? base, mine, theirs, local.repeated(), newest.handle.revision > local.handle.revision + 1);
  if (!merged) return null;
  const value = local.normalize(merged);
  return { value, theirs, handle: newest.handle, stored: same(value, theirs) };
}
