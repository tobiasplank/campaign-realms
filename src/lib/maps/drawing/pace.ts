/**
 * How often the painted drawing follows what others pull at (plan
 * 20261227_plan_map_drawing_together.md, step 4). On a map with thousands of
 * parts one movement takes a tenth of a second and more to paint, and it comes
 * several times a second. So the next one waits until the last is painted and
 * the page had time for everything else. Small maps never notice.
 */
/** Rest after painting, as a multiple of the time it took */
const REST = 4;

export interface Pace {
  /** Something moved; `run` starts now or as soon as there is time, once for all that came until then */
  ask: () => void;
  /** Time spent painting in one picture of the screen, and whether all is painted now */
  painted: (ms: number, done: boolean) => void;
  close: () => void;
}

interface PaceClock {
  now: () => number;
  later: (run: () => void, ms: number) => () => void;
}

const CLOCK: PaceClock = {
  now: () => performance.now(),
  later: (run, ms) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

export function openPace(run: () => void, { now, later }: PaceClock = CLOCK): Pace {
  let asked = false;
  let painting = false;
  let spent = 0;
  let free = 0;
  let stop: (() => void) | null = null;
  const go = () => {
    if (!asked || painting || stop) return;
    const rest = free - now();
    if (rest > 0) {
      stop = later(() => {
        stop = null;
        go();
      }, rest);
      return;
    }
    asked = false;
    painting = true;
    spent = 0;
    run();
  };
  return {
    ask: () => {
      asked = true;
      go();
    },
    painted: (ms, done) => {
      if (!painting) return;
      spent += ms;
      if (!done) return;
      painting = false;
      free = now() + REST * spent;
      go();
    },
    close: () => {
      asked = false;
      stop?.();
      stop = null;
    },
  };
}
