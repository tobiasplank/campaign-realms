/**
 * A sheet open on two devices, with the real hooks: what a DM role changed
 * and what the player changed survives a save the server refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import type { PlayRequestBody, StoredPlayRequest } from '../../../lib/play/requests';
import { emptyPlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { catchUp } from '../../../lib/play/rebase';
import { useOwnerPlayRequests } from '../usePlayRequests';
import { usePlayState, type PlayStateRebase, type PlayStateStore } from '../usePlayState';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
const server = vi.hoisted(() => ({ requests: [] as StoredPlayRequest[], bodies: new Map<string, PlayRequestBody>(), signal: () => {}, opening: null as Promise<void> | null, /** How often loading them fails */ fails: 0, /** How often removing a request fails */ keeps: 0 }));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
vi.mock('../../../lib/ui/toast', () => ({ showToast: () => undefined }));
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: (_campaign: unknown, _tables: unknown, reload: () => void) => void (server.signal = reload) }));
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
/** How often the page said that it can't store any more */
let conflicts = 0;
/** Whether the last one lost something the player changed here */
let lost: boolean | null = null;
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
  return { ...handle, revision: stored.revision };
};
const rebase: PlayStateRebase<CharacterPlayState> = async (local) => catchUp(local, { value: stored.value, handle: { key, keyVersion: stored.keyVersion ?? 1, revision: stored.revision } });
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
    useOwnerPlayRequests({ link, stateKey: play.sectionKey, state: play.state, update: play.update, enabled: true, settled: play.settled, changedText: '' });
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
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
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
});
