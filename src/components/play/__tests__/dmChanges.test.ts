/**
 * A DM role at a player's sheet, with the real hooks: what the player's
 * device stores shows, what the DM role changes goes out, and neither undoes
 * the other. Limits of the sheet cut what is shown, never what is sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyPlayPatch, RequestRefused, type PlayOutcome, type PlayRequestBody } from '../../../lib/play/requests';
import type { ChangeSender } from '../../../lib/play/sendChange';
import { currentHp, emptyPlayState, openedPlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { useDmChanges, type ChangeLost, type ChangesWait, type OpenedPlayState } from '../../character/useDmChanges';
import { fakeDocument } from './fakeReact';
import { useExternal } from '../useExternal';
import { usePlayState, type PlayStateStore } from '../usePlayState';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));

const slots = (first: number) => [first, 0, 0, 0, 0, 0, 0, 0, 0];
const plain: PlayLimits = { maxHp: 30, conModifier: 2, slots: slots(2), pact: null, hitDice: [{ die: 8, count: 3 }], uses: [], freeCasts: [] };
const charges = (key: string, max: number): PlayLimits['uses'][number] => ({ key, max }) as PlayLimits['uses'][number];
const withWand: PlayLimits = { ...plain, uses: [charges('item:wand', 7)] };
const start = emptyPlayState();
/** Fails or waits as a test wants; a change that gets through is known to the server */
const send = vi.fn<(body: PlayRequestBody) => Promise<void>>(async () => undefined);
const sent = () => send.mock.calls.map(([{ at: _at, ...body }]) => body);
const bodies = new Map<string, PlayRequestBody>();
const known = new Map<string, PlayOutcome>();
const sender: ChangeSender = {
  seal: async (body, id) => {
    bodies.set(id, body);
    return { id, keyVersion: 1, iv: '', ciphertext: '' };
  },
  post: async ({ id }) => {
    if (known.has(id)) throw new RequestRefused('here already');
    await send(bodies.get(id)!);
    known.set(id, 'waiting');
  },
  outcomes: async (ids) => Object.fromEntries(ids.map((id) => [id, known.get(id) ?? 'unknown'])),
};
/** The request arrives, its answer does not */
const answerLost = () =>
  send.mockImplementationOnce(async (body) => {
    for (const [id, sealed] of bodies) if (sealed === body) known.set(id, 'waiting');
    throw new Error('no answer');
  });

let play: PlayStateStore;
let waiting: ChangesWait;
let lost: ChangeLost;
let open: () => string[];
let limits: PlayLimits;
let opened: OpenedPlayState;
const reload = vi.fn();
const draw = () => {
  // Setting state inside an effect takes another round
  for (let round = 0; round < 3; round++)
    page.render(() => {
      const changes = useDmChanges(opened, sender, reload);
      ({ waiting, lost, open } = changes);
      play = usePlayState({ keyVersion: 1, initial: openedPlayState(opened.value, limits), handle: opened.handle, limits, enabled: true, store: changes.store });
      useExternal(changes.external, limits, play.update);
    });
};
/** The player's device stored this */
const stores = (value: CharacterPlayState) => {
  opened = { value, handle: { ...opened.handle, revision: opened.handle.revision + 1 } };
  draw();
};
/** The page loads the sheet again, after asking what became of its changes */
const reloads = async (value = opened.value) => {
  opened = { value, handle: { ...opened.handle, revision: opened.handle.revision + (value === opened.value ? 0 : 1) }, outcomes: await sender.outcomes(open()) };
  draw();
};
/** The player's device takes over what waits, on top of `value` */
const applies = (value: CharacterPlayState) =>
  [...known].reduce((now, [id, outcome]) => {
    const body = bodies.get(id);
    if (outcome !== 'waiting' || body?.kind !== 'change') return now;
    known.set(id, 'applied');
    return applyPlayPatch(now, body.patch, body.merge) ?? now;
  }, value);
const pass = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  draw();
};
const begin = (value: CharacterPlayState, known: PlayLimits = plain) => {
  limits = known;
  opened = { value, handle: { key: new Uint8Array(32), keyVersion: 1, revision: 1 } };
  draw();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.stubGlobal('document', fakeDocument());
});
afterEach(() => {
  page.reset();
  bodies.clear();
  known.clear();
  send.mockReset();
  send.mockImplementation(async () => undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what the player stores', () => {
  it('shows and sends nothing back', async () => {
    begin(start);
    stores({ ...start, damage: 4 });
    expect(play.state.damage).toBe(4);
    await pass(5000);
    expect(sent()).toEqual([]);
  });

  it('leaves a change of the DM role that was not sent yet, and both count', async () => {
    begin(start);
    play.update({ ...play.state, damage: 3, inspiration: true });
    await pass(600);
    stores({ ...start, damage: 1, conditions: ['prone'] });
    expect(play.state).toMatchObject({ damage: 4, inspiration: true, conditions: ['prone'] });
    await pass(5000);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 4, inspiration: true } }]);
  });

  it('counts the value of the DM role where both can not be told apart', async () => {
    begin(start);
    play.update({ ...play.state, conditions: ['poisoned'] });
    stores({ ...start, conditions: ['prone'], damage: 2 });
    await pass(5000);
    expect(play.state).toMatchObject({ conditions: ['poisoned'], damage: 2 });
    expect(sent()).toEqual([{ kind: 'change', patch: { conditions: ['poisoned'] } }]);
  });

  it('is not undone by a change that waits for its turn behind a slow one', async () => {
    send.mockImplementationOnce(() => new Promise((resolve) => setTimeout(resolve, 2000)));
    begin(start);
    play.update({ ...play.state, damage: 1 });
    await pass(1300);
    play.update({ ...play.state, inspiration: true });
    // The first request is through after 3.2 seconds, the next one may go 1.1 seconds later
    await pass(2400);
    expect(waiting).toBe('device');
    stores({ ...start, damage: 1, tempHp: 5, tempMax: 5 });
    expect(send).toHaveBeenCalledTimes(1);
    await pass(5000);
    expect(sent()).toEqual([
      { kind: 'change', patch: { damage: 1 } },
      { kind: 'change', patch: { inspiration: true } },
    ]);
    expect(play.state).toMatchObject({ damage: 1, tempHp: 5, tempMax: 5, inspiration: true });
  });
});

describe('a sheet with a lower maximum than the one the damage was counted on', () => {
  const on = (sheet: number, maxHp: number): PlayLimits => ({ ...plain, maxHp, sheet });
  const hurt: CharacterPlayState = { ...start, damage: 9, trackers: { maxHp: 13, sheet: 5 } };

  it('keeps the hit points, whether the page was open or is opened now, and sends nothing', async () => {
    begin(hurt, on(6, 8));
    expect(currentHp(play.state, limits)).toBe(4);
    page.reset();
    begin(hurt, on(5, 13));
    limits = on(6, 8);
    draw();
    expect(currentHp(play.state, limits)).toBe(4);
    await pass(5000);
    expect(sent()).toEqual([]);
  });

  it('counts a change on the new maximum, on both sides', async () => {
    begin(hurt, on(6, 8));
    play.update({ ...play.state, damage: 6 });
    await pass(5000);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 6, trackers: { maxHp: 8, sheet: 6 } } }]);
    // The player's device stored something else, still on its older sheet
    stores({ ...hurt, inspiration: true });
    expect(currentHp(play.state, limits)).toBe(2);
    expect(openedPlayState(applies(hurt), limits).damage).toBe(6);
  });
});

describe('limits that change', () => {
  const used: CharacterPlayState = { ...start, spentUses: { 'item:wand': 2 } };

  it('show spent charges once the inventory is there, and never give them back', async () => {
    begin(used);
    await pass(300);
    limits = withWand;
    draw();
    expect(play.state.spentUses).toEqual({ 'item:wand': 2 });
    await pass(5000);
    expect(sent()).toEqual([]);
  });

  it('do so for a newer state, too, and beside a change of the DM role', async () => {
    begin(start);
    stores(used);
    play.update({ ...play.state, damage: 5 });
    await pass(300);
    limits = withWand;
    draw();
    expect(play.state).toMatchObject({ damage: 5, spentUses: { 'item:wand': 2 } });
    await pass(5000);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 5 } }]);
    // Sent, not stored by the player yet: the inventory changes again
    limits = { ...withWand };
    draw();
    expect(play.state).toMatchObject({ damage: 5, spentUses: { 'item:wand': 2 } });
    await pass(5000);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('send a change made before they were known without what they cut', async () => {
    begin(used);
    play.update({ ...play.state, damage: 5 });
    await pass(3000);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 5 } }]);
    limits = withWand;
    draw();
    expect(play.state).toMatchObject({ damage: 5, spentUses: { 'item:wand': 2 } });
  });

  it('keep what a level up made room for: slots, Hit Dice, hit points', async () => {
    begin(start);
    // The state of the higher level comes before the sheet
    stores({ ...start, damage: 34, spentSlots: slots(3), spentHitDice: { 8: 4 } });
    expect(play.state).toMatchObject({ damage: 30, spentSlots: slots(2), spentHitDice: { 8: 3 } });
    limits = { ...plain, maxHp: 38, slots: slots(4), hitDice: [{ die: 8, count: 4 }] };
    draw();
    expect(play.state).toMatchObject({ damage: 34, spentSlots: slots(3), spentHitDice: { 8: 4 } });
    await pass(5000);
    expect(sent()).toEqual([]);
  });

  it('never undo a change of the DM role when an item was used up', async () => {
    begin(used, withWand);
    play.update({ ...play.state, damage: 9 });
    await pass(3000);
    limits = plain;
    draw();
    await pass(5000);
    expect(play.state.damage).toBe(9);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 9 } }]);
  });
});

it('sends a change again that did not go out', async () => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  send.mockRejectedValueOnce(new RequestRefused('not now'));
  begin(start);
  play.update({ ...play.state, damage: 5 });
  await pass(3000);
  play.update({ ...play.state, inspiration: true });
  await pass(3000);
  expect(sent().at(-1)).toEqual({ kind: 'change', patch: { damage: 5, inspiration: true } });
  errors.mockRestore();
});

describe('a change counts once', () => {
  const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

  it('when it arrived and only the answer got lost', async () => {
    quiet();
    begin({ ...start, damage: 4 });
    answerLost();
    play.update({ ...play.state, damage: 9, spentSlots: slots(1) });
    await pass(1300);
    expect(waiting).toBe('server');
    // The player's device has it already and stores it before this page tries again
    await reloads(applies({ ...start, damage: 4 }));
    expect(play.state).toMatchObject({ damage: 9, spentSlots: slots(1) });
    await pass(10_000);
    expect(waiting).toBe('device');
    await reloads();
    await pass(5000);
    expect(play.state).toMatchObject({ damage: 9, spentSlots: slots(1) });
    expect([waiting, lost, open()]).toEqual([null, null, []]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('when the player goes on with it before this page knows', async () => {
    quiet();
    begin({ ...start, damage: 4 });
    answerLost();
    play.update({ ...play.state, damage: 9 });
    await pass(1300);
    const taken = applies({ ...start, damage: 4 });
    // Healed by 3 there, hurt by 1 here
    await reloads({ ...taken, damage: 6 });
    play.update({ ...play.state, damage: play.state.damage + 1 });
    await pass(1_900);
    await reloads();
    await pass(5000);
    expect(play.state.damage).toBe(7);
    expect(sent().at(-1)).toEqual({ kind: 'change', patch: { damage: 7 } });
  });

  it('when two follow each other and the player stores something without them', async () => {
    send.mockImplementationOnce(() => new Promise((resolve) => setTimeout(resolve, 1500)));
    begin({ ...start, damage: 4 });
    play.update({ ...play.state, damage: 9 });
    await pass(1300);
    play.update({ ...play.state, damage: 11 });
    await reloads({ ...start, damage: 4, inspiration: true });
    expect(play.state).toMatchObject({ damage: 11, inspiration: true });
    await pass(8000);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 9 } }, { kind: 'change', patch: { damage: 11 } }]);
    await reloads(applies(opened.value));
    expect(play.state).toMatchObject({ damage: 11, inspiration: true });
    expect(waiting).toBeNull();
  });

  it.each([['refused', new RequestRefused('not now')], ['without an answer', new Error('offline')]])('when the inventory or the player changes something while it is %s', async (_what, failure) => {
    quiet();
    for (const change of ['inventory', 'player'] as const) {
      page.reset();
      bodies.clear();
      known.clear();
      send.mockReset();
      send.mockImplementation(async () => undefined);
      send.mockImplementationOnce(() => new Promise((_resolve, reject) => setTimeout(() => reject(failure), 1000)));
      begin(start);
      play.update({ ...play.state, damage: 5 });
      await pass(1300);
      if (change === 'inventory') {
        limits = withWand;
        draw();
      } else await reloads({ ...start, inspiration: true });
      expect(play.state.damage).toBe(5);
      await pass(6000);
      expect(play.state.damage).toBe(5);
      play.update({ ...play.state, conditions: ['prone'] });
      await pass(6000);
      expect(applies(start)).toMatchObject({ damage: 5, conditions: ['prone'] });
    }
  });

  it('and one the player heals away later does not come back', async () => {
    begin(start);
    play.update({ ...play.state, damage: 5 });
    await pass(3000);
    // Stored, but its request not removed yet: it still shows as it was sent
    await reloads({ ...start, damage: 2 });
    expect(play.state.damage).toBe(5);
    applies(start);
    await reloads();
    expect([play.state.damage, waiting]).toEqual([2, null]);
    await pass(5000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('a change that may not count', () => {
  it.each(['dropped', 'unknown'] as const)('is taken off the sheet and said (%s), and later changes stay', async (outcome) => {
    begin(start);
    play.update({ ...play.state, damage: 5 });
    await pass(3000);
    for (const id of known.keys()) known.set(id, outcome);
    play.update({ ...play.state, inspiration: true });
    await reloads();
    expect(play.state).toMatchObject({ damage: 0, inspiration: true });
    expect([lost, waiting]).toEqual([outcome === 'dropped' ? 'dropped' : 'unclear', null]);
    await pass(5000);
    expect(sent().at(-1)).toEqual({ kind: 'change', patch: { inspiration: true } });
  });

  it('is said when the device slept while the answer was missing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    begin(start);
    send.mockRejectedValue(new Error('offline'));
    play.update({ ...play.state, damage: 5 });
    await pass(1300);
    vi.setSystemTime(Date.now() + 3 * 24 * 60 * 60 * 1000);
    await pass(3000);
    expect([play.state.damage, lost, waiting]).toEqual([0, 'unclear', null]);
    send.mockImplementation(async () => undefined);
    await pass(5000);
    expect(send).toHaveBeenCalledTimes(1);
  });
});
