/** The camera of a map (plan 09): what stays put and what never leaves the screen */
import { describe, expect, it } from 'vitest';
import { besidePoint, between, covered, fitScale, fitView, follow, panBy, pinch, resized, reveal, SCALE_MAX, startView, toMap, toScreen, zoomAt } from '../camera';

const size = { width: 4000, height: 2000 };
const screen = { width: 1000, height: 800 };
const whole = fitView(size, screen);
const near = zoomAt(size, whole, { x: 500, y: 400 }, 4);
const close = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('camera', () => {
  it('shows the whole map in the middle, also a tiny one', () => {
    expect(whole.scale).toBe(0.25);
    close(toScreen(whole, { x: 2000, y: 1000 }), { x: 500, y: 400 });
    expect(fitScale({ width: 10, height: 10 }, screen)).toBe(SCALE_MAX);
  });

  it('starts filling the screen from the middle, and stays so in another size', () => {
    const start = startView(size, screen);
    expect(start.scale).toBeCloseTo(0.4);
    close(toMap(start, { x: 500, y: 400 }), { x: 2000, y: 1000 });
    expect(resized(size, start, { width: 1000, height: 1000 }).scale).toBeCloseTo(0.5);
    // Not only a sliver of a very wide map
    expect(startView(size, { width: 400, height: 2000 }).scale).toBeCloseTo(0.4);
  });

  it('keeps what is under the pointer while zooming', () => {
    const at = { x: 620, y: 300 };
    close(toMap(zoomAt(size, near, at, 1.7), at), toMap(near, at));
  });

  it('never zooms past its limits', () => {
    expect(zoomAt(size, near, { x: 0, y: 0 }, 1000).scale).toBe(SCALE_MAX);
    expect(zoomAt(size, near, { x: 0, y: 0 }, 0.001)).toEqual(whole);
  });

  it('never leaves a gap beside a map larger than the screen', () => {
    expect(panBy(size, near, 1e6, 1e6)).toMatchObject({ x: 0, y: 0 });
    const far = panBy(size, near, -1e6, -1e6);
    close(toScreen(far, { x: 4000, y: 2000 }), { x: 1000, y: 800 });
  });

  it('leaves a rim of parchment free around the map, but not at the start', () => {
    const framed = { ...screen, rim: 50 };
    const all = fitView(size, framed);
    close(toScreen(all, { x: 0, y: 1000 }), { x: 50, y: 400 });
    close(toScreen(all, { x: 4000, y: 1000 }), { x: 950, y: 400 });
    const start = startView(size, framed);
    close(toScreen(start, { x: 2000, y: 0 }), { x: 500, y: 0 });
    close(toScreen(panBy(size, start, 1e6, 1e6), { x: 0, y: 0 }), { x: 50, y: 50 });
    close(toScreen(panBy(size, start, -1e6, -1e6), { x: 4000, y: 2000 }), { x: 950, y: 750 });
    expect(resized(size, all, { width: 600, height: 500, rim: 20 })).toEqual(fitView(size, { width: 600, height: 500, rim: 20 }));
  });

  it('follows two fingers', () => {
    const from = [{ x: 400, y: 400 }, { x: 600, y: 400 }] as const;
    const to = [{ x: 350, y: 420 }, { x: 650, y: 420 }] as const;
    const next = pinch(size, near, from, to);
    expect(next.scale).toBeCloseTo(near.scale * 1.5);
    close(toMap(next, to[0]), toMap(near, from[0]));
    close(toMap(next, to[1]), toMap(near, from[1]));
  });

  it('keeps the middle when the screen changes, and a whole map whole', () => {
    const smaller = { width: 600, height: 500 };
    close(toMap(resized(size, near, smaller), { x: 300, y: 250 }), toMap(near, { x: 500, y: 400 }));
    expect(resized(size, whole, smaller)).toEqual(fitView(size, smaller));
  });

  it('brings a point into view and leaves the map alone when it is there', () => {
    const margin = { left: 50, top: 50, right: 50, bottom: 50 };
    const moved = toScreen(reveal(size, near, { x: 3000, y: 1000 }, margin), { x: 3000, y: 1000 });
    expect(moved.x).toBeCloseTo(950);
    expect(reveal(size, near, { x: 2000, y: 1000 }, margin)).toEqual(near);
  });

  it('glides without moving the point under the pointer', () => {
    const at = { x: 500, y: 400 };
    const to = zoomAt(size, near, at, 2);
    for (const part of [0, 0.3, 0.8]) close(toMap(between(near, to, part), at), toMap(near, at));
    expect(between(near, to, 1)).toBe(to);
    close(between(near, near, 0.5), near);
  });

  it('lets the map slide up behind a window at the bottom and settles back', () => {
    const phone = { width: 400, height: 600 };
    const room = { left: 80, top: 80, right: 80, bottom: 360 };
    const start = zoomAt(size, fitView(size, phone), { x: 200, y: 300 }, 4);
    const low = { x: 2000, y: 1950 };
    expect(toScreen(reveal(size, start, low, room), low).y).toBeGreaterThan(500);
    const shown = reveal(size, covered(size, start, 330), low, room);
    expect(toScreen(shown, low).y).toBeCloseTo(250);
    const back = covered(size, shown, 0);
    expect(toScreen(back, { x: 0, y: 2000 }).y).toBeCloseTo(600);
  });

  it('keeps the window beside a point on the screen', () => {
    const box = { width: 300, height: 200 };
    expect(besidePoint(screen, { x: 500, y: 400 }, box, 40, 10)).toEqual({ left: false, shift: 0 });
    expect(besidePoint(screen, { x: 900, y: 400 }, box, 40, 10).left).toBe(true);
    expect(besidePoint(screen, { x: 500, y: 780 }, box, 40, 10).shift).toBe(-90);
    expect(besidePoint(screen, { x: 500, y: 20 }, box, 40, 10).shift).toBe(90);
    expect(besidePoint(screen, { x: 500, y: 2000 }, box, 40, 10).shift).toBe(-100);
  });

  describe('over something laid out in pixels of the page', () => {
    const tree = { width: 3000, height: 1200, scaleMax: 1.5, fitMax: 1, opensAt: { x: 1500, y: 0 } };

    it('keeps its own limits', () => {
      expect(fitScale({ ...tree, width: 100, height: 100 }, screen)).toBe(1);
      expect(zoomAt(tree, startView(tree, screen), { x: 0, y: 0 }, 1000).scale).toBe(1.5);
    });

    it('starts at a point at the top, large enough to read', () => {
      const start = startView(tree, { ...screen, rim: 40 });
      expect(start.scale).toBe(0.9);
      close(toScreen(start, { x: 1500, y: 0 }), { x: 500, y: 40 });
      expect(startView({ ...tree, width: 900, height: 700, opensAt: { x: 450, y: 0 } }, screen).scale).toBe(1);
    });

    it('starts as large as the width allows, however far it reaches down', () => {
      const tall = { width: 800, height: 5000, scaleMax: 1.5, fitMax: 1.25, opensAt: { x: 400, y: 0 } };
      expect(startView(tall, screen).scale).toBe(1.25);
      expect(startView({ ...tall, width: 960 }, screen).scale).toBeCloseTo(screen.width / 960);
    });

    it('comes nearer to a card shown too small to read', () => {
      const margin = { left: 100, top: 100, right: 100, bottom: 100 };
      const whole = fitView(tree, screen);
      const shown = reveal(tree, whole, { x: 1500, y: 600 }, margin, 0.8);
      expect(whole.scale).toBeLessThan(0.8);
      expect(shown.scale).toBeCloseTo(0.8);
      expect(reveal(tree, shown, { x: 1500, y: 600 }, margin, 0.5).scale).toBeCloseTo(0.8);
    });

    it('keeps a card where it is when the tree is laid out anew', () => {
      const view = panBy(tree, startView(tree, screen), -100, -50);
      const wider = { ...tree, width: 4000, height: 2000 };
      close(toScreen(follow(wider, view, { x: 1500, y: 300 }, { x: 2100, y: 300 }), { x: 2100, y: 300 }), toScreen(view, { x: 1500, y: 300 }));
    });
  });
});
