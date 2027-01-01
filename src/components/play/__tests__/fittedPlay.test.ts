/**
 * The same sheet on two devices while a DM role lowers its maximum: every
 * device comes to the same hit points, whichever part reaches it first, and
 * what was changed on one of them meanwhile still counts.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import { catchUp } from '../../../lib/play/rebase';
import type { CharacterBuild } from '../../../lib/rules/srd521/types';
import { makeBuild, ref, srd } from '../../../lib/rules/srd521/__tests__/fixtures';
import { applyDamage, currentHp, emptyPlayState, heal, openedPlayState, parsePlayState, setRestChoice, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { fakeDocument } from './fakeReact';
import { useFittedPlay } from '../useFittedPlay';
import { useSettledChoices } from '../useSettledChoices';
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
  shown: ReturnType<typeof useFittedPlay>;
  /** The build of the sheet the device has, where the test looks at choices */
  build: CharacterBuild | null;
  /** The next save arrives, its answer does not */
  deaf: boolean;
}
let devices: Device[] = [];
const conflict = vi.fn();
/** Whether the pages are the owner's */
let owner = true;

const load = () => ({ value: parsePlayState(structuredClone(stored.value))!, revision: stored.revision });
const open = (index: number, limits: PlayLimits) => {
  react.pages[index].reset();
  devices[index] = { limits, opened: load(), page: fakeDocument(), asleep: false, deaf: false, build: null } as Device;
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
        if (device.deaf) throw new Error('no answer');
        return { ...handle, revision: stored.revision };
      },
      rebase: async (local) => {
        const newest = load();
        return catchUp(local, { value: newest.value, handle: { key, keyVersion: 1, revision: newest.revision } });
      },
    });
    device.shown = useFittedPlay(device.play, device.limits, device.opened.value, true);
    useSettledChoices(device.play, device.build, srd, device.limits.sheet, owner);
  });
};
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 100) {
    await vi.advanceTimersByTimeAsync(100);
    devices.forEach((device, index) => device.asleep || draw(index));
  }
};
const reads = (index: number) => [currentHp(devices[index].shown.state, devices[index].shown.limits), devices[index].shown.limits.maxHp];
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

// Loaded beforehand: the time of the test does not pass while a file is read
beforeAll(() => import('../../../lib/play/restBase'));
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
  owner = true;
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
      devices[PHONE].play.update((now) => change(now, devices[PHONE].shown.limits));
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

  it('stores nothing for a new sheet that changes no limit', async () => {
    start({ ...emptyPlayState(), damage: 15, trackers: { maxHp: 19, sheet: 5 } });
    takesSheet(PC, sheet(6, 19));
    await wait(5000);
    expect(stored.revision).toBe(3);
    takesSheet(PC, sheet(7, 8));
    await wait(3000);
    expect(reads(PC)).toEqual([4, 8]);
    expect(load().value).toMatchObject({ damage: 4, trackers: { maxHp: 8, sheet: 7 } });
  });

  it('takes what the other device stored when only its own fitting got no answer', async () => {
    // A state from before the number was kept: the phone stores it, and the answer is lost
    start();
    devices[PHONE].asleep = false;
    devices[PHONE].deaf = true;
    takesSheet(PHONE, sheet(6, 19));
    await wait(3000);
    expect(stored.revision).toBe(4);
    devices[PHONE].asleep = true;
    open(PC, sheet(6, 19));
    takesSheet(PC, sheet(7, 8));
    await wait(3000);
    devices[PC].play.update((now) => heal(now, devices[PC].shown.limits, 2));
    await wait(3000);
    expect(stored.revision).toBe(6);
    devices[PHONE].deaf = false;
    wakes(PHONE);
    takesSheet(PHONE, sheet(7, 8));
    await wait(10_000);
    expect(reads(PHONE)).toEqual([6, 8]);
    expect(devices[PHONE].play).toMatchObject({ stopped: false, failed: false, settled: true });
    expect(conflict).not.toHaveBeenCalled();
  });

  it('shows a page that stores nothing any more on its new sheet as well', async () => {
    start({ ...emptyPlayState(), damage: 15, trackers: { maxHp: 19, sheet: 5 } });
    devices[PHONE].asleep = false;
    devices[PHONE].deaf = true;
    devices[PHONE].play.update((now) => ({ ...now, deathSaves: { successes: 0, failures: 0 }, tempHp: 2, tempMax: 2 }));
    await wait(31_000);
    devices[PHONE].asleep = true;
    // Two more saves of others: nobody can tell any more what became of the change
    stored = { value: { ...load().value, tempHp: 7, tempMax: 7 }, revision: stored.revision + 2 };
    wakes(PHONE);
    await wait(5000);
    expect(devices[PHONE].play.stopped).toBe(true);
    takesSheet(PHONE);
    await wait(1000);
    expect(reads(PHONE)).toEqual([4, 8]);
  });

  it('fits nothing after an older page stored, and drops a list of former counters', async () => {
    start({ ...emptyPlayState(), damage: 5, trackers: [{ id: 't-x', name: 'Luck', max: 3, used: 1, recharge: 'long' }] });
    open(PC, after);
    expect(reads(PC)).toEqual([3, 8]);
    await wait(3000);
    expect(stored.revision).toBe(3);
  });
});

describe('the sheet is edited after a choice at the table', () => {
  const id = 'class.spells';
  const names = (...slugs: string[]) => slugs.map((slug) => ref('spell', slug));
  const cleric = (...slugs: string[]) => makeBuild({ level: 1, class: ref('class', 'cleric'), abilities: { method: 'standard-array', base: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 } }, choices: { [id]: names(...slugs) } });
  const old = cleric('bless', 'cure-wounds', 'command', 'sanctuary');
  const edited = cleric('bless', 'cure-wounds', 'healing-word', 'sanctuary');
  const table = names('bless', 'cure-wounds', 'command', 'guiding-bolt');
  const both = names('bless', 'cure-wounds', 'guiding-bolt', 'healing-word');
  const trackers = { maxHp: 19, sheet: 5 };
  /** As an older release stored it: nobody noted what the sheet said */
  const before = { ...emptyPlayState(), restChoices: { [id]: table }, trackers };
  const has = (index: number, build: CharacterBuild, revision: number) => {
    devices[index].build = build;
    takesSheet(index, sheet(revision, 19));
  };
  const starts = (value: object) => {
    stored = { value, revision: 3 };
    open(PC, sheet(5, 19));
    open(PHONE, sheet(5, 19));
  };

  it('notes once what the sheet says, on whichever page, and never again', async () => {
    starts(before);
    has(PC, old, 5);
    has(PHONE, old, 5);
    await wait(10_000);
    expect(stored.revision).toBe(4);
    expect(load().value.restBase).toEqual({ [id]: { picks: old.choices[id], sheet: 5 } });
    open(PC, sheet(5, 19));
    has(PC, old, 5);
    await wait(5000);
    expect(stored.revision).toBe(4);
    expect(conflict).not.toHaveBeenCalled();
  });

  it('takes the edit over once, and a page with the older sheet does not undo it', async () => {
    starts(setRestChoice({ ...emptyPlayState(), trackers }, id, table, { picks: old.choices[id], sheet: 5 }));
    has(PC, edited, 6);
    has(PHONE, old, 5);
    await wait(5000);
    expect(load().value).toMatchObject({ restChoices: { [id]: both }, restBase: { [id]: { picks: edited.choices[id], sheet: 6 } } });
    const { revision } = stored;
    // The phone hears of it, still with its sheet, and gets the new one later
    devices[PHONE].asleep = true;
    await wait(31_000);
    wakes(PHONE);
    await wait(5000);
    expect(devices[PHONE].play.state.restBase?.[id].sheet).toBe(6);
    devices[PHONE].play.update((now) => applyDamage(now, devices[PHONE].shown.limits, 3));
    await wait(5000);
    has(PHONE, edited, 6);
    await wait(10_000);
    expect(load().value).toMatchObject({ damage: 3, restChoices: { [id]: both }, restBase: { [id]: { picks: edited.choices[id], sheet: 6 } } });
    expect(stored.revision).toBe(revision + 1);
    expect(conflict).not.toHaveBeenCalled();
  });

  it('leaves both what the other page changed meanwhile', async () => {
    starts(before);
    // A choice on the phone, damage on the other page, and both note what the sheet says at the same moment
    const other = names('bless', 'cure-wounds', 'guiding-bolt', 'healing-word');
    devices[PHONE].play.update((now) => setRestChoice(now, id, other, { picks: old.choices[id], sheet: 5 }));
    devices[PC].play.update((now) => applyDamage(now, devices[PC].shown.limits, 4));
    has(PC, old, 5);
    has(PHONE, old, 5);
    await wait(15_000);
    expect(load().value).toMatchObject({ damage: 4, restChoices: { [id]: other }, restBase: { [id]: { picks: old.choices[id], sheet: 5 } } });
    for (const index of [PC, PHONE]) {
      devices[index].asleep = true;
      await wait(31_000);
      wakes(index);
      await wait(3000);
      expect(devices[index].play.state).toMatchObject({ damage: 4, restChoices: { [id]: other } });
    }
    expect(conflict).not.toHaveBeenCalled();
  });

  it('stores nothing where the page is not the owner\'s, nor without a stored sheet', async () => {
    owner = false;
    starts(before);
    has(PC, edited, 6);
    await wait(5000);
    expect(stored.revision).toBe(3);
    owner = true;
    devices[PC].limits = { ...sheet(6, 19), sheet: undefined };
    draw(PC);
    await wait(5000);
    expect(load().value).not.toHaveProperty('restBase');
  });
});
