/** When the menus of the header open and close under the mouse */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HOVER_CLOSE_MS, HOVER_OPEN_MS, hoverMenus } from '../hoverMenus';

const page = { open: undefined as string | undefined, free: true, focus: '' };
const make = () =>
  hoverMenus<string>({
    opened: () => page.open,
    open: (menu) => void (page.open = menu),
    close: () => void (page.open = undefined),
    mayOpen: () => page.free,
    holds: (menu) => page.focus === menu,
  });
let menus = make();

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(page, { open: undefined, free: true, focus: '' });
  menus = make();
});
afterEach(() => void vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTime(ms);

it('opens after a short wait and not in passing', () => {
  menus.enter('play');
  wait(HOVER_OPEN_MS - 1);
  expect(page.open).toBeUndefined();
  menus.leave('play');
  wait(1000);
  expect(page.open).toBeUndefined();
  menus.enter('play');
  wait(HOVER_OPEN_MS);
  expect(page.open).toBe('play');
});

it('goes to the neighbour at once, also from the way between them', () => {
  menus.enter('play');
  wait(HOVER_OPEN_MS);
  menus.leave('play');
  menus.enter('world');
  expect(page.open).toBe('world');
  menus.leave('world');
  wait(HOVER_CLOSE_MS - 1);
  menus.enter('play');
  expect(page.open).toBe('play');
});

it('leaves time for the way into the panel and closes after it', () => {
  menus.enter('play');
  wait(HOVER_OPEN_MS);
  menus.leave('play');
  wait(HOVER_CLOSE_MS - 1);
  menus.enter('play');
  wait(1000);
  expect(page.open).toBe('play');
  menus.leave('play');
  wait(HOVER_CLOSE_MS);
  expect(page.open).toBeUndefined();
});

it('keeps a menu open after the click that follows its opening, until the next click', () => {
  menus.enter('play');
  wait(HOVER_OPEN_MS);
  menus.click('play');
  expect(page.open).toBe('play');
  menus.leave('play');
  wait(1000);
  expect(page.open).toBe('play');
  menus.enter('play');
  menus.click('play');
  expect(page.open).toBeUndefined();
});

it('goes to the neighbour of a clicked menu too, which then closes as any other', () => {
  menus.enter('play');
  menus.click('play');
  menus.leave('play');
  menus.enter('world');
  expect(page.open).toBe('world');
  menus.leave('world');
  wait(HOVER_CLOSE_MS);
  expect(page.open).toBeUndefined();
});

it('leaves a menu the keyboard opened or uses', () => {
  menus.click('play', true);
  menus.enter('world');
  menus.leave('world');
  wait(1000);
  expect(page.open).toBe('play');
  page.open = undefined;
  menus.click('play');
  menus.keep();
  menus.enter('world');
  wait(1000);
  expect(page.open).toBe('play');
});

it('opens at once with a click before the wait is over, and stays', () => {
  menus.enter('play');
  menus.click('play');
  expect(page.open).toBe('play');
  menus.leave('play');
  wait(1000);
  expect([page.open, menus.isByMouse()]).toEqual(['play', false]);
  menus.click('world');
  expect(page.open).toBe('world');
});

it('does nothing beside another open panel, and never takes away the panel the focus is in', () => {
  page.free = false;
  menus.enter('play');
  wait(1000);
  expect(page.open).toBeUndefined();
  page.free = true;
  menus.enter('play');
  wait(HOVER_OPEN_MS);
  page.focus = 'play';
  menus.leave('play');
  menus.enter('world');
  menus.leave('world');
  wait(1000);
  expect(page.open).toBe('play');
});

it('forgets what it was about to do', () => {
  menus.enter('play');
  menus.rest();
  wait(1000);
  expect(page.open).toBeUndefined();
});
