/** The list stands where it stood after a short entry took the page */
import { describe, expect, it } from 'vitest';
import { pagePlace } from '../pagePlace';

/** A window 800 high: like a browser, it never stays below the end of the page */
function page(height: number) {
  let y = 0;
  let all = height;
  const to = (top: number) => {
    y = Math.max(0, Math.min(top, all - 800));
  };
  return { y: () => y, to, grow: (next: number) => { all = next; to(y); } };
}

describe('pagePlace', () => {
  it('goes back to the place the entry was chosen at, though the entry is short', () => {
    const list = page(4000);
    const place = pagePlace(list);
    list.to(1146);
    place.leave();
    list.grow(700);
    expect(list.y()).toBe(0);
    list.grow(4000);
    place.back();
    expect(list.y()).toBe(1146);
  });

  it('takes a new place for every entry and moves nothing without one', () => {
    const list = page(4000);
    const place = pagePlace(list);
    list.to(794);
    place.back();
    expect(list.y()).toBe(794);
    place.leave();
    place.back();
    list.to(200);
    place.leave();
    list.to(0);
    place.back();
    expect(list.y()).toBe(200);
  });
});
