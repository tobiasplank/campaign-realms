/**
 * A DM role at a player's sheet, with the real hooks: what the player's
 * device stored shows once and never undoes a later change of the DM role.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SectionHandle } from '../../../lib/characters/client';
import { emptyPlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { fakeDocument } from './fakeReact';
import { useExternal } from '../useExternal';
import { usePlayState, type PlayStateStore } from '../usePlayState';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));

const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] };
const initial = emptyPlayState();
const store = vi.fn(async (_value: CharacterPlayState, handle: SectionHandle) => handle);
let play: PlayStateStore;
const draw = (external: CharacterPlayState | null, sheetLimits: PlayLimits) =>
  page.render(() => {
    play = usePlayState({ keyVersion: 1, initial, handle: null, limits: sheetLimits, enabled: true, store });
    useExternal(external, play.update);
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('document', fakeDocument());
});
afterEach(() => {
  page.reset();
  store.mockClear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps a change when the sheet is worked out anew', async () => {
  draw(null, limits);
  const stored = { ...initial, damage: 4 };
  draw(stored, limits);
  expect(play.state.damage).toBe(4);
  play.update({ ...play.state, damage: 9 });
  draw(stored, limits);
  await vi.advanceTimersByTimeAsync(3000);
  // The player used an item up: same play state, new limits
  draw(stored, { ...limits });
  await vi.advanceTimersByTimeAsync(3000);
  expect(play.state.damage).toBe(9);
  expect(store.mock.calls.at(-1)?.[0].damage).toBe(9);
  draw({ ...stored, damage: 7 }, { ...limits });
  expect(play.state.damage).toBe(7);
});
