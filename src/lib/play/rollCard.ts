/**
 * Where a roll of the sheet shows its result (redesign, stage 6): the card
 * of the page (`RollCard`) when one stands there, otherwise the caller falls
 * back to a toast. Behind an open window the card could not be reached, so
 * rolls made there stay toasts, which move above windows by themselves.
 */
import type { RollEntry } from './rollLog';

export interface ShownRoll {
  entry: RollEntry;
  /** Why it counts as it does (conditions, traits, a re-roll) */
  note?: string;
  /** A trait may roll it again */
  action?: { label: string; run: () => void };
  /** The same roll once more; absent where the first result was already booked */
  again?: () => void;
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
export const showRoll = (roll: ShownRoll, blocked: () => boolean = () => document.querySelector('dialog:modal') !== null): boolean => !blocked() && cards.give(roll);

/** The list of the latest rolls (RollLogButton) */
export const registerRollList = (open: () => void): (() => void) => lists.register(open);
export const openRollList = (): boolean => lists.give(null);
