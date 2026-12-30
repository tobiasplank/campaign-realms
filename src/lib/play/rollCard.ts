/**
 * Where a roll of the sheet shows its result (redesign, stage 6): the card
 * of the page (`RollCard`) when one stands there, otherwise the caller falls
 * back to a toast. Behind an open window the card could not be reached, so
 * rolls made there stay toasts, which move above windows by themselves; a
 * window that closes with the roll is waited for.
 */
import type { RollEntry } from './rollLog';

export interface RollGroup {
  /** The same object for all of them */
  of: object;
  /** What this one is, e.g. the damage type */
  part: string;
  /** The entry it takes the place of (a re-roll) */
  replaces?: string;
}

/** What a trait may do with a shown roll */
export interface RollAction {
  label: string;
  run: () => void;
  /** The same once a use is spent elsewhere: fewer left, or nothing */
  spent?: () => RollAction | undefined;
}

export interface ShownRoll {
  entry: RollEntry;
  /** Why it counts as it does (conditions, traits, a re-roll) */
  note?: string;
  /** A trait may roll it again */
  action?: RollAction;
  /** The same roll once more; absent where the first result was already booked */
  again?: () => void;
  /** One of several rolls of the same thing (a spell with two damage types): they share the card */
  group?: RollGroup;
  /** The campaign's dice stream shows it to everyone */
  shared: boolean;
}

/** One place in the page that takes something, the newest one that stands there */
function slot<T>() {
  const takers: ((value: T) => void)[] = [];
  return {
    register(take: (value: T) => void): () => void {
      takers.push(take);
      return () => {
        const index = takers.indexOf(take);
        if (index >= 0) takers.splice(index, 1);
      };
    },
    /** False when nobody takes it */
    give(value: T): boolean {
      const take = takers.at(-1);
      take?.(value);
      return take !== undefined;
    },
  };
}

const cards = slot<ShownRoll>();
const lists = slot<null>();

export const registerRollCard = cards.register;

/** Windows, drawers and the list of rolls lie over the card */
const COVERS = 'dialog:modal, .realm-drawer, [data-roll-list]';
const isCovered = () => document.querySelector(COVERS) !== null;

/** `otherwise` shows it when no card can: nobody would see it behind a window */
export function showRoll(roll: ShownRoll, otherwise: () => void, covered: () => boolean = isCovered): void {
  const give = () => {
    if (covered() || !cards.give(roll)) otherwise();
  };
  // The press that rolled may close its window
  if (covered()) setTimeout(give, 0);
  else give();
}

/** What the card shows after `next`: rolls of one group stand together */
export function joinRolls(shown: readonly ShownRoll[], next: ShownRoll): ShownRoll[] {
  const { group } = next;
  if (!group || shown[0]?.group?.of !== group.of) return [next];
  const at = group.replaces === undefined ? -1 : shown.findIndex(({ entry }) => entry.id === group.replaces);
  if (at < 0) return [...shown, next];
  // Its use is gone for the others as well
  return shown.with(at, next).map((roll) => {
    if (roll === next || !roll.action?.spent) return roll;
    const { action, ...rest } = roll;
    const left = action.spent?.();
    return left ? { ...rest, action: left } : rest;
  });
}

/** The list of the latest rolls (RollLogButton) */
export const registerRollList = (open: () => void): (() => void) => lists.register(open);
export const openRollList = (): boolean => lists.give(null);
