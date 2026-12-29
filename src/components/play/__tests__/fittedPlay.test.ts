/**
 * The same sheet on two devices while a DM role lowers its maximum: every
 * device comes to the same hit points, whichever part reaches it first, and
 * what was changed on one of them meanwhile still counts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import { catchUp } from '../../../lib/play/rebase';
import { applyDamage, currentHp, emptyPlayState, heal, openedPlayState, parsePlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { fakeDocument } from './fakeReact';
import { useFittedPlay } from '../useFittedPlay';
import { usePlayState, type PlayStateStore } from '../usePlayState';

type Page = ReturnType<(typeof import('./fakeReact'))['fakePage']>;
const react = await vi.hoisted(async () => {
  const { fakePage } = await import('./fakeReact');
  const pages = [fakePage(), fakePage()];
  const now = { page: pages[0] };
  const pass = (name: keyof (typeof now.page)['hooks']) => (...args: unknown[]) => (now.page.hooks[name] as (...args: unknown[]) => unknown)(...args);
  return { pages, now, hooks: { useMemo: pass('useMemo'), useCallback: pass('useCallback'), useRef: pass('useRef'), useState: pass('useState'), useEffect: pass('useEffect') } };
});
vi.mock('react', async (original) => ({ ...(await original<object>()), ...react.hooks }));

const key = new Uint8Array(32);
const sheet = (revision: number, maxHp: number): PlayLimits => ({ maxHp, sheet: revision, conModifier: 0, slots: [0, 0, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] });
const [before, after] = [sheet(5, 19), sheet(6, 8)];
const [PC, PHONE] = [0, 1];
let stored: { value: unknown; revision: number };
interface Device {
  limits: PlayLimits;
  opened: { value: CharacterPlayState; revision: number };
  page: ReturnType<typeof fakeDocument>;
  asleep: boolean;
  play: PlayStateStore;
  shown: PlayLimits;
}
let devices: Device[] = [];
const conflict = vi.fn();

const load = () => ({ value: parsePlayState(structuredClone(stored.value))!, revision: stored.revision });
const open = (index: number, limits: PlayLimits) => {
  react.pages[index].reset();
  devices[index] = { limits, opened: load(), page: fakeDocument(), asleep: false } as Device;
  draw(index);
};
const draw = (index: number) => {
  const device = devices[index];
  react.now.page = react.pages[index] as Page;
  vi.stubGlobal('document', device.page);
  react.now.page.render(() => {
    device.play = usePlayState({
      keyVersion: 1,
      initial: openedPlayState(device.opened.value, device.limits),
      handle: { key, keyVersion: 1, revision: device.opened.revision },
      limits: device.limits,
      enabled: true,
      onConflict: conflict,
      store: async (value: CharacterPlayState, handle: SectionHandle) => {
        if (handle.revision !== stored.revision) throw new CharacterApiError(409, 'changed');
        stored = { value: JSON.parse(JSON.stringify(value)), revision: handle.revision + 1 };
        return { ...handle, revision: stored.revision };
      },
      rebase: async (local) => {
        const newest = load();
        return catchUp(local, { value: newest.value, handle: { key, keyVersion: 1, revision: newest.revision } });
      },
    });
    device.shown = useFittedPlay(device.play, device.limits, device.opened.value, true);
  });
};
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 100) {
    await vi.advanceTimersByTimeAsync(100);
    devices.forEach((device, index) => device.asleep || draw(index));
  }
};
const reads = (index: number) => [currentHp(devices[index].play.state, devices[index].shown), devices[index].shown.maxHp];
const takesSheet = (index: number, limits = after) => {
  devices[index].limits = limits;
  draw(index);
};
const wakes = (index: number) => {
  devices[index].asleep = false;
  vi.stubGlobal('document', devices[index].page);
  devices[index].page.comeBack();
};
/** 4 of 19 on both, and the phone falls asleep */
const start = (value: object = { ...emptyPlayState(), damage: 15 }) => {
  stored = { value, revision: 3 };
  open(PC, before);
  open(PHONE, before);
  devices[PHONE].asleep = true;
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('navigator', {});
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  conflict.mockClear();
});
afterEach(() => {
  for (const page of react.pages) page.reset();
  devices = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a DM role lowers the maximum while the sheet is open on two devices', () => {
  it('leaves both at the same hit points when the play state arrives before the sheet', async () => {
    start();
    takesSheet(PC);
    await wait(3000);
    expect(reads(PC)).toEqual([4, 8]);
    await wait(30_000);
    wakes(PHONE);
    await wait(500);
    // Its sheet is still the old one
    expect(devices[PHONE].limits.maxHp).toBe(19);
    expect(reads(PHONE)).toEqual([4, 8]);
    takesSheet(PHONE);
    await wait(10_000);
    expect(reads(PHONE)).toEqual([4, 8]);
    expect(load().value).toMatchObject({ damage: 4, trackers: { maxHp: 8, sheet: 6 } });
    // Only the first device had anything to store
    expect(stored.revision).toBe(4);
    open(PC, after);
    await wait(3000);
    expect(reads(PC)).toEqual([4, 8]);
    expect(conflict).not.toHaveBeenCalled();
  });

  it('does the same when the sheet arrives first', async () => {
    start();
    takesSheet(PC);
    await wait(3000);
    devices[PHONE].asleep = false;
    takesSheet(PHONE);
    await wait(10_000);
    expect(reads(PHONE)).toEqual([4, 8]);
    expect(load().value.damage).toBe(4);
    expect(conflict).not.toHaveBeenCalled();
  });

  it.each([
    ['healed', (now: CharacterPlayState, limits: PlayLimits) => heal(now, limits, 1), 5],
    ['hurt', (now: CharacterPlayState, limits: PlayLimits) => applyDamage(now, limits, 3), 1],
  ] as const)('counts what was %s on the phone before it heard of the change', async (_name, change, hp) => {
    for (const sheetFirst of [false, true]) {
      start();
      devices[PHONE].play.update((now) => change(now, devices[PHONE].shown));
      takesSheet(PC);
      await wait(3000);
      devices[PHONE].asleep = false;
      if (sheetFirst) takesSheet(PHONE);
      await wait(5000);
      takesSheet(PHONE);
      await wait(5000);
      expect(reads(PHONE)).toEqual([hp, 8]);
      expect(load().value.damage).toBe(8 - hp);
    }
    expect(conflict).not.toHaveBeenCalled();
  });

  it('fits a state whose device stored the sheet but not the state', async () => {
    start({ ...emptyPlayState(), damage: 15, trackers: { maxHp: 19, sheet: 5 } });
    open(PC, after);
    expect(reads(PC)).toEqual([4, 8]);
    await wait(3000);
    expect(load().value).toMatchObject({ damage: 4, trackers: { maxHp: 8, sheet: 6 } });
  });

  it('fits nothing after an older page stored, and drops a list of former counters', async () => {
    start({ ...emptyPlayState(), damage: 5, trackers: [{ id: 't-x', name: 'Luck', max: 3, used: 1, recharge: 'long' }] });
    open(PC, after);
    expect(reads(PC)).toEqual([3, 8]);
    await wait(3000);
    expect(stored.revision).toBe(3);
  });
});
