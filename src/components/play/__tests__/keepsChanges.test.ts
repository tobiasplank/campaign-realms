/**
 * A sheet open on two devices, with the real hooks: what a DM role changed
 * and what the player changed survives a save the server refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import type { PlayRequestBody, StoredPlayRequest } from '../../../lib/play/requests';
import { emptyPlayState, heal, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { catchUp } from '../../../lib/play/rebase';
import { castWith } from '../../../lib/play/spellbook';
import { undoable } from '../../character/sheet/takeBack';
import { useOwnerPlayRequests } from '../usePlayRequests';
import { fakeDocument } from './fakeReact';
import { usePlayState, type PlayStateRebase, type PlayStateStore } from '../usePlayState';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
const server = vi.hoisted(() => ({ requests: [] as StoredPlayRequest[], bodies: new Map<string, PlayRequestBody>(), signal: () => {}, /** Something of the player's characters was stored */ stored: () => {}, opening: null as Promise<void> | null, /** How often loading them fails */ fails: 0, /** How often removing a request fails */ keeps: 0 }));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
vi.mock('../../../lib/ui/toast', () => ({ showToast: () => undefined }));
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: (_campaign: unknown, tables: readonly string[], reload: () => void) => void (server[tables.includes('characters') ? 'stored' : 'signal'] = reload) }));
vi.mock('../../../lib/play/requests', async (original) => ({
  ...(await original<object>()),
  fetchPlayRequests: async () => {
    if (server.fails-- > 0) throw new Error('down');
    return [...server.requests];
  },
  openPlayRequest: async (_key: unknown, _character: unknown, _version: unknown, stored: StoredPlayRequest) => {
    await server.opening;
    return server.bodies.get(stored.id) ?? null;
  },
  deletePlayRequests: async (_character: string, ids: string[]) => {
    if (ids.length > 0 && server.keeps-- > 0) throw new Error('down');
    server.requests = server.requests.filter((item) => !ids.includes(item.id));
  },
}));

const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: [4, 2, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] };
const key = new Uint8Array(32);
const link = { campaignId: 'c', characterId: 'bram' };

/** The section as the server holds it */
let stored: { value: CharacterPlayState; revision: number; keyVersion?: number };
/** Why the next saves fail */
let failing: Error[] = [];
/** The next save arrives, only its answer is lost */
let answerLost = false;
/** The answer to a save takes until then */
let slow: Promise<void> | null = null;
/** How often the page said that it can't store any more */
let conflicts = 0;
/** Whether the last one lost something the player changed here */
let lost: boolean | null = null;
let shown: ReturnType<typeof fakeDocument>;
/** How often the page read the newest state, and how often that fails */
let reads = 0;
let unreachable = 0;
let view: { play: PlayStateStore };
let opened: { value: CharacterPlayState; handle: SectionHandle | null };

const store = async (value: CharacterPlayState, handle: SectionHandle): Promise<SectionHandle> => {
  const failure = failing.shift();
  if (failure) throw failure;
  if (handle.revision !== stored.revision) throw new CharacterApiError(409, 'changed');
  stored = { value, revision: handle.revision + 1 };
  if (answerLost) {
    answerLost = false;
    throw new Error('network');
  }
  const { revision } = stored;
  await slow;
  return { ...handle, revision };
};
const rebase: PlayStateRebase<CharacterPlayState> = async (local) => {
  reads++;
  await new Promise((resolve) => setTimeout(resolve, 50));
  if (unreachable-- > 0) throw new Error('network');
  return catchUp(local, { value: stored.value, handle: { key, keyVersion: stored.keyVersion ?? 1, revision: stored.revision } });
};
/** Another device of the player stores */
const elsewhere = (patch: Partial<CharacterPlayState>) => {
  stored = { ...stored, value: { ...stored.value, ...patch }, revision: stored.revision + 1 };
};
const change = (patch: Partial<CharacterPlayState>) => {
  view.play.update({ ...view.play.state, ...patch });
  render();
};
/** Whether the browser asks before the page is left */
const warns = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
const render = () =>
  page.render(() => {
    const play = usePlayState({ keyVersion: 1, initial: opened.value, handle: opened.handle, limits, enabled: true, store, rebase, onConflict: (own) => void (conflicts++, (lost = own)) });
    useOwnerPlayRequests({ link, stateKey: play.sectionKey, state: play.state, limits, update: play.update, taken: play.taken, enabled: true, settled: play.settled, changedText: '' });
    view = { play };
  });
const open = () => {
  page.reset();
  opened = { value: stored.value, handle: stored.revision > 0 ? { key, keyVersion: 1, revision: stored.revision } : null };
  render();
};
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 100) {
    await vi.advanceTimersByTimeAsync(100);
    render();
  }
};
const dmChanges = (id: string, patch: Partial<CharacterPlayState>) => {
  server.requests.push({ id, kind: 'change', keyVersion: 1, iv: '', ciphertext: '', senderId: 'dm', createdAt: '' });
  server.bodies.set(id, { kind: 'change', patch, at: Date.now() });
  server.signal();
};

beforeEach(() => {
  vi.useFakeTimers();
  const kept = new Map<string, string>();
  const localStorage = { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => void kept.set(name, value), removeItem: (name: string) => void kept.delete(name) };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout, localStorage }));
  shown = fakeDocument();
  vi.stubGlobal('document', shown);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  server.requests = [];
  server.bodies.clear();
  server.opening = null;
  server.keeps = 0;
  server.fails = 0;
  failing = [];
  answerLost = false;
  conflicts = 0;
  lost = null;
  reads = 0;
  unreachable = 0;
  stored = { value: emptyPlayState(), revision: 3 };
  open();
});
afterEach(() => {
  page.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what a DM role changed on an open sheet', () => {
  it('stores a use at once when asked', async () => {
    open();
    await wait(3000);
    change({ spentSlots: [1, 0, 0, 0, 0, 0, 0, 0, 0] });
    await wait(100);
    expect(stored.value.spentSlots[0]).toBe(0);
    view.play.storeNow();
    await wait(100);
    expect(stored.value.spentSlots[0]).toBe(1);
    expect(warns()).toBe(false);
    // Nothing waits: nothing is stored again
    const { revision } = stored;
    view.play.storeNow();
    await wait(3000);
    expect(stored.revision).toBe(revision);
  });

  it('is stored, and its request goes', async () => {
    dmChanges('a', { damage: 5 });
    await wait(3000);
    expect([stored.value.damage, server.requests.length]).toEqual([5, 0]);
  });

  it('waits on the server until the sheet that holds it is stored', async () => {
    failing = [new CharacterApiError(500, 'down')];
    dmChanges('a', { damage: 5 });
    await wait(3000);
    expect(view.play.state.damage).toBe(5);
    // The page is closed before anything else changes
    open();
    await wait(3000);
    expect([stored.value.damage, server.requests.length]).toEqual([5, 0]);
  });

  it('tries again to remove a request that is stored', async () => {
    server.keeps = 2;
    dmChanges('a', { damage: 5 });
    await wait(3000);
    expect([stored.value.damage, server.requests.length]).toEqual([5, 1]);
    await wait(6000);
    expect(server.requests).toEqual([]);
  });

  it('does not come over what the player changed since when its request could not be removed', async () => {
    const id = '0b6f3a2e-51c4-4a4e-9a53-0d7c1f0e8a11';
    server.keeps = 1;
    dmChanges(id, { damage: 5 });
    await wait(3000);
    expect([stored.value.damage, server.requests.length]).toEqual([5, 1]);
    change({ damage: 2 });
    await wait(1500);
    // The page was left before the request went
    server.requests = [{ id, kind: 'change', keyVersion: 1, iv: '', ciphertext: '', senderId: 'dm', createdAt: '' }];
    window.localStorage.setItem('realm-changes-stored:bram', JSON.stringify([id]));
    open();
    await wait(3000);
    expect([stored.value.damage, view.play.state.damage, server.requests.length]).toEqual([2, 2, 0]);
    expect(window.localStorage.getItem('realm-changes-stored:bram')).toBeNull();
  });

  it('is remembered on this device until its request is gone', async () => {
    const id = '0b6f3a2e-51c4-4a4e-9a53-0d7c1f0e8a11';
    server.keeps = 1;
    dmChanges(id, { damage: 5 });
    await wait(2000);
    expect(window.localStorage.getItem('realm-changes-stored:bram')).toBe(JSON.stringify([id]));
    await wait(6000);
    expect([server.requests.length, window.localStorage.getItem('realm-changes-stored:bram')]).toEqual([0, null]);
  });

  it('arrives without another signal when loading it failed at first', async () => {
    server.fails = 2;
    dmChanges('a', { damage: 5 });
    await wait(1000);
    expect(view.play.state.damage).toBe(0);
    await wait(9000);
    expect([stored.value.damage, server.requests.length]).toEqual([5, 0]);
  });

  it('is nothing the player lost when only it meets a change of another device', async () => {
    elsewhere({ damage: 4, tempHp: 3, tempMax: 3 });
    dmChanges('a', { damage: 5 });
    await wait(6000);
    expect([conflicts, lost, server.requests.length]).toEqual([1, false, 1]);
    // Loading the page brings both
    open();
    await wait(3000);
    expect(stored.value).toMatchObject({ damage: 5, tempHp: 3 });
    expect(server.requests).toEqual([]);
  });

  it('leaves alone what the player changes while it is being opened', async () => {
    let open = () => {};
    server.opening = new Promise((resolve) => (open = resolve));
    dmChanges('a', { damage: 5 });
    await wait(100);
    view.play.update({ ...view.play.state, inspiration: true });
    render();
    open();
    await wait(3000);
    expect(stored.value).toMatchObject({ damage: 5, inspiration: true });
  });

  it('arrives also on a sheet that was opened for the first time', async () => {
    stored = { value: emptyPlayState(), revision: 0 };
    open();
    // The page stores the first play state itself
    view.play.update(view.play.state);
    await wait(3000);
    dmChanges('a', { damage: 5 });
    await wait(3000);
    expect([stored.value.damage, server.requests.length]).toEqual([5, 0]);
  });
});

describe('a sheet another device stored first', () => {
  it('keeps both changes when they touch different fields', async () => {
    elsewhere({ inspiration: true });
    change({ damage: 5 });
    await wait(6000);
    expect(stored.value).toMatchObject({ damage: 5, inspiration: true });
    expect(view.play.state).toMatchObject({ damage: 5, inspiration: true });
    expect([conflicts, view.play.settled, view.play.failed, warns()]).toEqual([0, true, false, false]);
  });

  it('adds up damage from both', async () => {
    elsewhere({ damage: 4 });
    change({ damage: 5 });
    await wait(6000);
    expect([stored.value.damage, view.play.state.damage, conflicts]).toEqual([9, 9, 0]);
  });

  it('keeps what is changed while the newest state is read', async () => {
    elsewhere({ inspiration: true });
    change({ damage: 5 });
    await wait(1300);
    change({ damage: 7 });
    await wait(6000);
    expect(stored.value).toMatchObject({ damage: 7, inspiration: true });
  });

  it('does not count a change twice whose save arrived without an answer', async () => {
    answerLost = true;
    change({ damage: 5 });
    await wait(3000);
    expect(stored.value.damage).toBe(5);
    change({ damage: 8 });
    await wait(6000);
    expect([stored.value.damage, conflicts]).toEqual([8, 0]);
  });

  it('does not count damage of a DM role twice that both devices applied', async () => {
    failing = [new CharacterApiError(500, 'down')];
    dmChanges('a', { damage: 5 });
    await wait(3000);
    // The other device applied the request too, then healed
    elsewhere({ damage: 5 });
    elsewhere({ damage: 2 });
    change({ inspiration: true });
    await wait(6000);
    expect([stored.value.damage, stored.value.inspiration, conflicts]).toEqual([2, false, 1]);
  });

  it('does not count a DM role twice when the other device stores it while this one merges', async () => {
    elsewhere({ inspiration: true });
    dmChanges('a', { damage: 5 });
    // Refused and merged, but not stored yet: the other device applied the request as well
    await wait(2000);
    expect([view.play.state.damage, view.play.state.inspiration, stored.value.damage]).toEqual([5, true, 0]);
    elsewhere({ damage: 5 });
    await wait(6000);
    expect([stored.value.damage, view.play.state.damage, conflicts]).toEqual([5, 5, 0]);
  });

  it('stops and says so when both changed the same field differently', async () => {
    elsewhere({ exhaustion: 2 });
    change({ exhaustion: 1 });
    await wait(6000);
    expect([stored.value.exhaustion, conflicts, lost, view.play.leader]).toEqual([2, 1, true, false]);
    // Nothing is shown any more that would not be stored
    const shown = view.play.state;
    change({ damage: 3 });
    await wait(3000);
    expect([view.play.state, stored.value.damage, conflicts]).toEqual([shown, 0, 2]);
  });

  it('stops when the section has a new key', async () => {
    elsewhere({ inspiration: true });
    stored.keyVersion = 2;
    change({ damage: 5 });
    await wait(6000);
    expect([stored.value.damage, conflicts]).toEqual([0, 1]);
  });

  it('warns before the page is left with a change that is not stored', async () => {
    failing = [new CharacterApiError(500, 'down')];
    expect(warns()).toBe(false);
    change({ damage: 5 });
    await wait(3000);
    expect([view.play.failed, warns()]).toEqual([true, true]);
    change({ damage: 6 });
    await wait(3000);
    expect([stored.value.damage, view.play.failed, warns()]).toEqual([6, false, false]);
  });

  it('lets the page be left while only a change of a DM role or a booking of a fight is not stored', async () => {
    failing = [new CharacterApiError(500, 'down')];
    dmChanges('a', { damage: 5 });
    await wait(3000);
    expect([view.play.state.damage, view.play.settled, warns()]).toEqual([5, false, false]);
    view.play.update({ ...view.play.state, damage: 9 }, false, false, true);
    render();
    await wait(1000);
    expect([view.play.settled, warns()]).toEqual([false, false]);
    change({ inspiration: true });
    expect(warns()).toBe(true);
    await wait(6000);
    expect([stored.value.damage, stored.value.inspiration, warns()]).toEqual([9, true, false]);
  });
});

describe('a sheet the player comes back to', () => {
  const later = 60_000;

  it('shows what another device stored, and stores nothing itself', async () => {
    await wait(later);
    elsewhere({ damage: 7 });
    shown.comeBack();
    await wait(200);
    expect([view.play.state.damage, view.play.settled, reads, warns()]).toEqual([7, true, 1, false]);
    await wait(5000);
    expect(stored.revision).toBe(4);
    change({ damage: 9 });
    await wait(3000);
    expect([stored.value.damage, stored.revision, conflicts]).toEqual([9, 5, 0]);
  });

  it('keeps it when an action in the fight ends after that', async () => {
    await wait(later);
    elsewhere({ damage: 7 });
    // The spell is on its way to the fight while the newest state arrives
    const acting = view.play;
    shown.comeBack();
    await wait(200);
    acting.update((now) => castWith(now, limits, { kind: 'slot', level: 1, left: 4 }));
    await wait(3000);
    expect([stored.value.damage, stored.value.spentSlots[0], conflicts]).toEqual([7, 1, 0]);
  });

  it('takes back only what an undone action changed', async () => {
    change({ damage: 10 });
    await wait(later);
    const takeBack = undoable({ limits, onChange: view.play.update }, (now) => ({ ...heal(now, limits, 4), doses: { salve: 2 } }));
    await wait(later);
    elsewhere({ damage: 9, inspiration: true });
    shown.comeBack();
    await wait(200);
    (await takeBack())();
    await wait(3000);
    expect(stored.value).toMatchObject({ damage: 13, inspiration: true });
    expect(stored.value.doses ?? {}).toEqual({});
    // The damage that is back is no new hit on the armor
    expect(view.play.taken.current.state).toBe(view.play.state);
  });

  it('does not undo what was changed again elsewhere', async () => {
    const takeBack = undoable({ limits, onChange: view.play.update }, (now) => ({ ...now, sustenance: { food: 1, water: 0, fasting: 0 } }));
    await wait(later);
    elsewhere({ sustenance: { food: 1, water: 1, fasting: 0 } });
    shown.comeBack();
    await wait(200);
    await expect(takeBack()).rejects.toThrow();
    expect(view.play.state.sustenance).toMatchObject({ food: 1, water: 1 });
  });

  it('does not bring back an old change of a DM role that the other device went on from', async () => {
    await wait(later);
    let open = () => {};
    server.opening = new Promise((resolve) => (open = resolve));
    dmChanges('a', { damage: 5 });
    await wait(100);
    // The other device has applied it, was healed and is about to remove the request
    elsewhere({ damage: 2 });
    shown.comeBack();
    await wait(200);
    open();
    await wait(500);
    expect(view.play.state.damage).toBe(2);
    server.requests = [];
    await wait(6000);
    expect([view.play.state.damage, stored.value.damage]).toEqual([2, 2]);
  });

  it('applies a change of a DM role right after another device stored something else', async () => {
    await wait(later);
    elsewhere({ inspiration: true });
    shown.comeBack();
    await wait(200);
    dmChanges('a', { damage: 5 });
    await wait(6000);
    expect(stored.value).toMatchObject({ damage: 5, inspiration: true });
    expect(server.requests).toEqual([]);
  });

  it('changes nothing when nobody stored', async () => {
    await wait(later);
    const before = view.play.state;
    shown.comeBack();
    await wait(3000);
    expect([view.play.state === before, reads, stored.revision]).toEqual([true, 1, 3]);
  });

  it('asks seldom', async () => {
    shown.comeBack();
    await wait(later);
    for (let times = 0; times < 5; times++) shown.comeBack();
    await wait(2000);
    expect(reads).toBe(1);
  });

  it('puts what was not stored on top', async () => {
    failing = [new CharacterApiError(500, 'down')];
    change({ damage: 5 });
    await wait(later);
    elsewhere({ inspiration: true });
    shown.comeBack();
    await wait(6000);
    expect(stored.value).toMatchObject({ damage: 5, inspiration: true });
    expect([view.play.settled, conflicts]).toEqual([true, 0]);
  });

  it('keeps what is changed while the newest state is on its way', async () => {
    await wait(later);
    elsewhere({ inspiration: true });
    shown.comeBack();
    change({ damage: 5 });
    await wait(6000);
    expect(stored.value).toMatchObject({ damage: 5, inspiration: true });
    expect([view.play.state, view.play.settled, conflicts]).toEqual([stored.value, true, 0]);
  });

  it('leaves a field alone until the player is done with it', async () => {
    await wait(later);
    elsewhere({ inspiration: true });
    shown.focus();
    shown.comeBack();
    await wait(3000);
    expect([reads, view.play.state.inspiration]).toEqual([0, false]);
    // What the field stores goes the usual way
    change({ damage: 5 });
    shown.blur();
    await wait(6000);
    expect(stored.value).toMatchObject({ damage: 5, inspiration: true });
    expect(conflicts).toBe(0);
  });

  it('asks again when the network was not back yet, but not for ever', async () => {
    await wait(later);
    elsewhere({ damage: 7 });
    unreachable = 1;
    shown.comeBack();
    await wait(6000);
    expect([view.play.state.damage, reads]).toEqual([7, 2]);
    await wait(later);
    unreachable = 99;
    shown.comeBack();
    await wait(later);
    expect(reads).toBe(5);
  });

  it('says nothing when the section has a new key and nothing is lost', async () => {
    await wait(later);
    elsewhere({ damage: 7 });
    stored.keyVersion = 2;
    shown.comeBack();
    await wait(3000);
    expect([conflicts, view.play.leader]).toEqual([0, true]);
  });
});

describe('a sheet that stays open while another device stores', () => {
  /** The other device stores, and the owner's topic tells */
  const storedElsewhere = (patch: Partial<CharacterPlayState>) => {
    elsewhere(patch);
    server.stored();
  };

  it('shows it without anybody coming back, and stores nothing for it', async () => {
    storedElsewhere({ spentSlots: [2, 0, 0, 0, 0, 0, 0, 0, 0] });
    await wait(1000);
    expect(view.play.state.spentSlots[0]).toBe(2);
    await wait(5000);
    expect([stored.revision, conflicts]).toEqual([4, 0]);
  });

  it('puts what the player just changed on top', async () => {
    change({ inspiration: true });
    storedElsewhere({ damage: 4 });
    await wait(6000);
    expect(stored.value).toMatchObject({ damage: 4, inspiration: true });
    expect(view.play.state).toMatchObject({ damage: 4, inspiration: true });
    expect(conflicts).toBe(0);
  });

  it('stores what the player changed in time while others store all the while', async () => {
    change({ inspiration: true });
    for (let second = 0; second < 5; second++) {
      server.stored();
      await wait(500);
      server.stored();
      await wait(500);
    }
    expect(stored.value.inspiration).toBe(true);
  });

  it('waits while the player is typing', async () => {
    shown.focus();
    storedElsewhere({ damage: 4 });
    await wait(3000);
    expect([reads, view.play.state.damage]).toEqual([0, 0]);
    shown.blur();
    await wait(1000);
    expect(view.play.state.damage).toBe(4);
  });

  it('asks once more for what was stored while it asked', async () => {
    storedElsewhere({ damage: 4 });
    // The answer is on its way when the next save arrives
    await vi.advanceTimersByTimeAsync(60);
    server.stored();
    elsewhere({ damage: 6 });
    server.stored();
    await wait(1000);
    expect(view.play.state.damage).toBe(6);
  });

  it('asks once more for what was stored while it saved', async () => {
    let arrive: () => void = () => undefined;
    slow = new Promise((resolve) => (arrive = resolve));
    change({ inspiration: true });
    await wait(1500);
    storedElsewhere({ damage: 4 });
    arrive();
    slow = null;
    await wait(2000);
    expect(view.play.state).toMatchObject({ damage: 4, inspiration: true });
    expect(conflicts).toBe(0);
  });
});
