import { describe, expect, it } from 'vitest';
import { afterScroll, afterScrollNear, atPageEdge, atRest, AWAY_AFTER_PX, coveredBelow, type ScrollAway } from '../scrollAway';

const along = (start: ScrollAway, ...tops: number[]) => tops.reduce(afterScroll, start);

describe('a bar that makes room while reading on', () => {
  it('goes away on the way down and comes back on the way up', () => {
    const down = along(atRest(0), 5, 10, 40, 200);
    expect(down.away).toBe(true);
    expect(along(down, 195, 180).away).toBe(false);
  });

  it('counts many small steps together', () => {
    expect(along(atRest(100), ...Array.from({ length: AWAY_AFTER_PX }, (_, step) => 101 + step)).away).toBe(true);
  });

  it('stays as it is while a finger only trembles', () => {
    expect(along(atRest(100), 104, 99, 106, 101).away).toBe(false);
    expect(along({ away: true, from: 300 }, 296, 302, 294).away).toBe(true);
  });

  it('measures the way back from the furthest point', () => {
    expect(along({ away: true, from: 300 }, 500, 500 - AWAY_AFTER_PX).away).toBe(false);
  });
});

describe('atPageEdge', () => {
  const page = (scrollTop: number) => ({ scrollTop, scrollHeight: 2000, clientHeight: 700 });

  it('holds at the start and where the bar would stand at the end anyway', () => {
    expect(atPageEdge(page(0), 80)).toBe(true);
    expect(atPageEdge(page(1300), 80)).toBe(true);
    expect(atPageEdge(page(1220), 80)).toBe(true);
    // Pulled beyond the edge by a finger
    expect(atPageEdge(page(-30), 80)).toBe(true);
  });

  it('does not hold in between', () => {
    expect(atPageEdge(page(AWAY_AFTER_PX), 80)).toBe(false);
    expect(atPageEdge(page(1200), 80)).toBe(false);
  });

  it('holds on a page with nothing to scroll', () => {
    expect(atPageEdge({ scrollTop: 0, scrollHeight: 700, clientHeight: 700 }, 80)).toBe(true);
  });
});

describe('afterScrollNear', () => {
  const EDGE = 1200;
  const along = (start: ScrollAway, ...tops: number[]) => tops.map((top) => (start = afterScrollNear(start, top, () => top >= EDGE)).away);

  it('does not flicker while a finger trembles just before the page ends', () => {
    expect(along({ away: true, from: 1190 }, 1202, 1197, 1202, 1197, 1202)).toEqual([false, false, false, false, false]);
  });

  it('goes away again after a real way down before the edge', () => {
    expect(along(atRest(1100), 1105, 1100 + AWAY_AFTER_PX)).toEqual([false, true]);
  });
});

describe('coveredBelow', () => {
  it('is what the keyboard hides of a box', () => {
    expect(coveredBelow(760, { offsetTop: 0, height: 460 })).toBe(300);
    // The browser moved the page up itself, or there is no keyboard
    expect(coveredBelow(760, { offsetTop: 384, height: 460 })).toBe(0);
    expect(coveredBelow(760, { offsetTop: 0, height: 844 })).toBe(0);
  });
});
