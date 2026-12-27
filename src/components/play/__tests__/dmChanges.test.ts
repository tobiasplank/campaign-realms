/**
 * A DM role at a player's sheet, with the real hooks: what the player's
 * device stores shows, what the DM role changes goes out, and neither undoes
 * the other. Limits of the sheet cut what is shown, never what is sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SectionHandle } from '../../../lib/characters/client';
import type { PlayRequestBody } from '../../../lib/play/requests';
import { emptyPlayState, normalizePlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { useDmChanges } from '../../character/useDmChanges';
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
const send = vi.fn<(body: PlayRequestBody) => Promise<void>>(async () => undefined);
const sent = () => send.mock.calls.map(([{ at: _at, ...body }]) => body);

let play: PlayStateStore;
let waiting: boolean;
let limits: PlayLimits;
let opened: { value: CharacterPlayState; handle: SectionHandle };
const draw = () => {
  // Setting state inside an effect takes another round
  for (let round = 0; round < 3; round++)
    page.render(() => {
      const changes = useDmChanges(opened, send);
      waiting = changes.waiting;
      play = usePlayState({ keyVersion: 1, initial: normalizePlayState(opened.value, limits), handle: opened.handle, limits, enabled: true, store: changes.store });
      useExternal(changes.external, limits, play.update);
    });
};
/** The player's device stored this */
const stores = (value: CharacterPlayState) => {
  opened = { value, handle: { ...opened.handle, revision: opened.handle.revision + 1 } };
  draw();
};
const pass = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  draw();
};
const open = (value: CharacterPlayState, known: PlayLimits = plain) => {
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
  send.mockReset();
  send.mockImplementation(async () => undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('what the player stores', () => {
  it('shows and sends nothing back', async () => {
    open(start);
    stores({ ...start, damage: 4 });
    expect(play.state.damage).toBe(4);
    await pass(5000);
    expect(sent()).toEqual([]);
  });

  it('leaves a change of the DM role that was not sent yet, and both count', async () => {
    open(start);
    play.update({ ...play.state, damage: 3, inspiration: true });
    await pass(600);
    stores({ ...start, damage: 1, conditions: ['prone'] });
    expect(play.state).toMatchObject({ damage: 4, inspiration: true, conditions: ['prone'] });
    await pass(5000);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 4, inspiration: true } }]);
  });

  it('counts the value of the DM role where both can not be told apart', async () => {
    open(start);
    play.update({ ...play.state, conditions: ['poisoned'] });
    stores({ ...start, conditions: ['prone'], damage: 2 });
    await pass(5000);
    expect(play.state).toMatchObject({ conditions: ['poisoned'], damage: 2 });
    expect(sent()).toEqual([{ kind: 'change', patch: { conditions: ['poisoned'] } }]);
  });

  it('is not undone by a change that waits for its turn behind a slow one', async () => {
    send.mockImplementationOnce(() => new Promise((resolve) => setTimeout(resolve, 2000)));
    open(start);
    play.update({ ...play.state, damage: 1 });
    await pass(1300);
    play.update({ ...play.state, inspiration: true });
    // The first request is through after 3.2 seconds, the next one may go 1.1 seconds later
    await pass(2400);
    expect(waiting).toBe(true);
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

describe('limits that change', () => {
  const used: CharacterPlayState = { ...start, spentUses: { 'item:wand': 2 } };

  it('show spent charges once the inventory is there, and never give them back', async () => {
    open(used);
    await pass(300);
    limits = withWand;
    draw();
    expect(play.state.spentUses).toEqual({ 'item:wand': 2 });
    await pass(5000);
    expect(sent()).toEqual([]);
  });

  it('do so for a newer state, too, and beside a change of the DM role', async () => {
    open(start);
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
    open(used);
    play.update({ ...play.state, damage: 5 });
    await pass(3000);
    expect(sent()).toEqual([{ kind: 'change', patch: { damage: 5 } }]);
    limits = withWand;
    draw();
    expect(play.state).toMatchObject({ damage: 5, spentUses: { 'item:wand': 2 } });
  });

  it('keep what a level up made room for: slots, Hit Dice, hit points', async () => {
    open(start);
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
    open(used, withWand);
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
  send.mockRejectedValueOnce(new Error('offline'));
  open(start);
  play.update({ ...play.state, damage: 5 });
  await pass(3000);
  play.update({ ...play.state, inspiration: true });
  await pass(3000);
  expect(sent().at(-1)).toEqual({ kind: 'change', patch: { damage: 5, inspiration: true } });
  errors.mockRestore();
});
