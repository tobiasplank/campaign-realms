/**
 * What DM roles hear while links to something hidden leave the entries
 * players receive (hidden links, `AudienceAutomat`). Usually that is done
 * before anybody notices. When the server makes it wait, a message says that
 * players can still read it, goes away once it is stored, and gives way to
 * another one naming what could not be stored.
 */
import type { OnHiding } from './links';

export const STILL_HIDING_MS = 8000;

export interface HidingMessages<W extends string> {
  /** Still at it after a few seconds */
  hiding: (where: W, names: readonly string[]) => void;
  /** Stored: the message above is no longer true */
  settled: (where: W) => void;
  /** Could not be stored */
  failed: (where: W, names: readonly string[]) => void;
}

export function hidingWatch<W extends string>(say: HidingMessages<W>): (where: W, step: (onHiding: OnHiding) => Promise<readonly string[]>) => Promise<void> {
  const waiting = new Set<W>();
  /** What failed is told already; a later run without failures lets it come again */
  const told = new Set<W>();
  return async (where, step) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onHiding: OnHiding = (names) => {
      if (names.length === 0 || timer !== undefined || told.has(where)) return;
      timer = setTimeout(() => {
        waiting.add(where);
        say.hiding(where, names);
      }, STILL_HIDING_MS);
    };
    try {
      const failed = await step(onHiding);
      if (waiting.delete(where)) say.settled(where);
      if (failed.length === 0) told.delete(where);
      else if (!told.has(where)) {
        told.add(where);
        say.failed(where, failed);
      }
    } finally {
      clearTimeout(timer);
    }
  };
}
