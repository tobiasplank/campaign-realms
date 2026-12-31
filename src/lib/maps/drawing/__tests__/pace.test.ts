import { describe, expect, it } from 'vitest';
import { openPace } from '../pace';

function paced() {
  let time = 1000;
  let runs = 0;
  let timers: { at: number; run: () => void }[] = [];
  const pace = openPace(() => void runs++, {
    now: () => time,
    later: (run, ms) => {
      const timer = { at: time + ms, run };
      timers.push(timer);
      return () => void (timers = timers.filter((other) => other !== timer));
    },
  });
  const pass = (ms: number) => {
    time += ms;
    const due = timers.filter(({ at }) => at <= time);
    timers = timers.filter(({ at }) => at > time);
    due.forEach(({ run }) => run());
  };
  return { pace, pass, runs: () => runs, waiting: () => timers.length };
}

describe('how often the painting follows others', () => {
  it('starts at once and takes everything together that comes while it paints', () => {
    const { pace, runs, pass } = paced();
    pace.ask();
    expect(runs()).toBe(1);
    pace.ask();
    pace.ask();
    pace.painted(30, false);
    pass(500);
    expect(runs()).toBe(1);
    pace.painted(20, true);
    pass(199);
    expect(runs()).toBe(1);
    pass(1);
    expect(runs()).toBe(2);
    pace.painted(1, true);
    pass(1000);
    expect(runs()).toBe(2);
  });

  it('does not wait where painting takes no time', () => {
    const { pace, runs } = paced();
    for (let index = 0; index < 5; index += 1) {
      pace.ask();
      pace.painted(0, true);
    }
    expect(runs()).toBe(5);
  });

  it('counts only what it has started itself', () => {
    const { pace, runs } = paced();
    pace.painted(500, true);
    pace.ask();
    expect(runs()).toBe(1);
  });

  it('is silent after closing', () => {
    const { pace, runs, pass, waiting } = paced();
    pace.ask();
    pace.painted(50, true);
    pace.ask();
    expect(waiting()).toBe(1);
    pace.close();
    pass(1000);
    expect(runs()).toBe(1);
  });
});
