/**
 * The figures of an open map in a DM's hands (plan
 * 20261227_plan_map_figures.md, section 5.3): what is changed shows at once
 * and is stored in its turn, one save after the other. While one runs,
 * further changes wait and go together. What could not be stored stays in
 * sight as "not saved". Knows neither keys nor server: `parts` do that.
 */
import { changed, type FigureChange } from './changes';
import type { Board, Figure } from './figure';

export interface HandParts<L extends { figures: readonly Figure[] }> {
  /** The figures as they stand now; null when the map is gone */
  load: () => Promise<L | null>;
  save: (changes: readonly FigureChange[]) => Promise<Board>;
  /** Whether trying the same again is pointless: such a change is let go of */
  isRefused: (err: unknown) => boolean;
  onRefused: (err: unknown) => void;
  onChange: () => void;
}

export type HandState = 'idle' | 'saving' | 'failed';

export interface FigureHand<L> {
  state: () => HandState;
  /** Why saving stopped */
  problem: () => unknown;
  /** What was loaded last, with every change since */
  loaded: () => L;
  figures: () => readonly Figure[];
  change: (changes: readonly FigureChange[]) => void;
  retry: () => void;
  /** Lets go of what could not be stored */
  discard: () => void;
  /** Another browser changed something */
  reload: () => Promise<void>;
  /** The page is left: what waits is still stored */
  close: () => void;
}

export function openHand<L extends { figures: readonly Figure[] }>(first: L, parts: HandParts<L>): FigureHand<L> {
  let loaded = first;
  let waiting: FigureChange[] = [];
  let state: HandState = 'idle';
  let problem: unknown = null;
  let closed = false;
  /** Counts saves, so that nothing loaded before one ends comes after it */
  let saves = 0;
  /** Somebody else changed something while a save ran */
  let behind = false;

  const tell = () => {
    if (!closed) parts.onChange();
  };

  const reload = async (): Promise<void> => {
    if (state === 'saving') {
      behind = true;
      return;
    }
    const count = saves;
    const next = await parts.load();
    if (!next || closed) return;
    if (count !== saves) return reload();
    loaded = next;
    tell();
  };

  const run = async (): Promise<void> => {
    if (state === 'saving') return;
    state = 'saving';
    problem = null;
    tell();
    // One by one after a refusal, so that only the one that is refused goes
    let most = Infinity;
    while (waiting.length > 0) {
      const sent = waiting.slice(0, most);
      try {
        const { figures } = await parts.save(sent);
        loaded = { ...loaded, figures };
        waiting = waiting.slice(sent.length);
      } catch (err) {
        if (!parts.isRefused(err)) {
          problem = err;
          break;
        }
        if (sent.length > 1) {
          most = 1;
          continue;
        }
        waiting = waiting.slice(1);
        parts.onRefused(err);
      } finally {
        saves += 1;
      }
      tell();
    }
    state = problem === null ? 'idle' : 'failed';
    tell();
    if (!behind || closed) return;
    behind = false;
    await reload().catch(() => undefined);
  };

  return {
    state: () => state,
    problem: () => problem,
    loaded: () => loaded,
    figures: () => waiting.reduce(changed, loaded.figures),
    change: (changes) => {
      if (changes.length === 0) return;
      waiting.push(...changes);
      tell();
      void run();
    },
    retry: () => void run(),
    discard: () => {
      waiting = [];
      state = 'idle';
      problem = null;
      tell();
    },
    reload,
    close: () => {
      closed = true;
    },
  };
}
