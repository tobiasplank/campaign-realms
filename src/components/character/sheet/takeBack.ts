/**
 * "Undo" of a toast for what an action changed on the play state (paper doll,
 * food, items used up). Only that change is taken back: what another device,
 * a Dungeon Master or the player did since then stays.
 */
import { normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import type { Change } from '../../play/usePlayState';

/** Loads what it needs and answers with what takes the change back; throws where nobody can tell any more how to */
export type TakeBack = () => Promise<() => void>;

/**
 * Whether "Undo" brings back all of it. What a DM role takes from the
 * inventory is an entry nobody can take back (`entryId` null although
 * something was `booked`), and a roll `asked` of the player heals later;
 * bringing back only the rest would be worse than none.
 */
export const canTakeBack = ({ booked, entryId, asked = false }: { booked: boolean; entryId: string | null; asked?: boolean }): boolean => !asked && (!booked || entryId !== null);

export function undoable(play: { limits: PlayLimits; onChange: (next: Change, repeated?: boolean, back?: boolean) => void }, change: (now: CharacterPlayState) => CharacterPlayState): TakeBack {
  let done: { before: CharacterPlayState; after: CharacterPlayState } | null = null;
  play.onChange((before) => {
    const after = change(before);
    done = { before, after: normalizePlayState(after, play.limits) };
    return after;
  });
  return async () => {
    const { rebasePlayState } = await import('../../../lib/play/rebase');
    const without = (now: CharacterPlayState) => done && rebasePlayState(done.after, done.before, now);
    let possible = false;
    play.onChange((now) => {
      possible = without(now) !== null;
      return now;
    });
    if (!possible) throw new Error('changed since');
    return () => play.onChange((now) => without(now) ?? now, false, true);
  };
}
