import { describe, expect, it } from 'vitest';
import { isBar, stacks, toastPlace, type Taken } from '../toastPlace';

const box = (left: number, top: number, width: number, height: number, weight = 1): Taken => ({ left, top, right: left + width, bottom: top + height, weight });
const phone = box(0, 0, 360, 740);
const sheet = box(12, 12, 336, 716);

describe('toastPlace', () => {
  it('keeps the usual corner while it covers nothing', () => {
    expect(toastPlace(box(0, 0, 1280, 800), box(320, 100, 640, 640), [box(500, 700, 80, 36)], () => 50)).toEqual({ left: 848, top: 734, width: 416 });
  });

  it('stays in the corner beside the dialog where it would cover its buttons', () => {
    const place = toastPlace(box(0, 0, 1280, 800), box(320, 100, 640, 640), [box(850, 690, 90, 40)], (width) => (width < 400 ? 130 : 110));
    expect(place).toEqual({ left: 966, top: 654, width: 298 });
  });

  it('goes up from the corner on a page', () => {
    const page = box(0, 0, 390, 844);
    expect(toastPlace(page, null, [box(200, 780, 170, 44)], () => 52)).toEqual({ left: 16, top: 720, width: 358 });
    expect(toastPlace(page, null, [], () => 52).top).toBe(776);
  });

  it('goes further up on a page only for what must stay readable', () => {
    const page = box(0, 0, 390, 844);
    const high = box(8, 400, 374, 440, 10);
    expect(toastPlace(page, null, [high], () => 140).top).toBeGreaterThan(460);
    expect(toastPlace(page, null, [{ ...high, clear: true }], () => 140).top + 140).toBeLessThanOrEqual(394);
  });

  it('stands above the menu and the bars of a page, also two messages on a small phone', () => {
    const page = box(0, 0, 320, 568);
    const menu = { ...box(0, 496, 320, 72, 40), clear: true as const };
    const fight = { ...box(12, 430, 296, 54, 40), clear: true as const };
    for (const height of [60, 250, 320]) expect(toastPlace(page, null, [menu, fight], () => height).top + height, String(height)).toBeLessThanOrEqual(424);
  });

  it('puts the buttons below a text that has too little room beside them', () => {
    expect([stacks(1, 6), stacks(2, 15), stacks(3, 15)]).toEqual([false, false, false]);
    expect([stacks(2, 8), stacks(4, 15)]).toEqual([true, true]);
  });

  it('tells a bar from a panel beside the page', () => {
    const page = box(0, 0, 1280, 800);
    expect(isBar(box(0, 728, 1280, 72), page)).toBe(true);
    expect(isBar(box(900, 80, 380, 720), page)).toBe(false);
  });

  it('covers a field rather than a button', () => {
    const low = box(0, 0, 360, 140);
    expect(toastPlace(low, low, [box(16, 20, 200, 30), box(16, 90, 100, 30, 10)], () => 60).top).toBeLessThan(30);
  });

  it('goes to the top when the dialog has its buttons at the bottom', () => {
    expect(toastPlace(phone, sheet, [box(220, 680, 120, 40)], () => 50)).toEqual({ left: 16, top: 16, width: 328 });
  });

  it('stands beside the close button and reckons with the height of the narrower toast', () => {
    const place = toastPlace(phone, sheet, [box(220, 680, 120, 40), box(306, 20, 36, 36)], (width) => (width < 300 ? 70 : 50));
    expect(place).toEqual({ left: 16, top: 16, width: 284 });
  });

  it('looks further down when the top is taken as well', () => {
    const place = toastPlace(phone, sheet, [box(220, 680, 120, 40), box(16, 10, 330, 100)], () => 50);
    expect(place.top).toBeGreaterThanOrEqual(116);
    expect(place.top).toBeLessThan(130);
  });

  it('stays above the keyboard', () => {
    const place = toastPlace(box(0, 40, 360, 330), sheet, [], () => 50);
    expect(place).toEqual({ left: 16, top: 304, width: 328 });
  });

  it('covers as little as possible when nothing is free', () => {
    const small = box(0, 0, 360, 200);
    const place = toastPlace(small, small, [box(0, 0, 360, 100), box(300, 150, 60, 50)], () => 60);
    expect(place.top).toBe(112);
  });
});
