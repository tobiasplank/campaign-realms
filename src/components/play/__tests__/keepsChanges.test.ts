/**
 * A sheet open on two devices, with the real hooks: what a DM role changed
 * and what the player changed survives a save the server refuses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import type { PlayRequestBody, StoredPlayRequest } from '../../../lib/play/requests';
import { emptyPlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { useOwnerPlayRequests } from '../usePlayRequests';
import { usePlayState, type PlayStateStore } from '../usePlayState';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
const server = vi.hoisted(() => ({ requests: [] as StoredPlayRequest[], bodies: new Map<string, PlayRequestBody>(), signal: () => {} }));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
vi.mock('../../../lib/ui/toast', () => ({ showToast: () => undefined }));
vi.mock('../../../lib/realtime/useRealtime', () => ({ useRealtime: (_campaign: unknown, _tables: unknown, reload: () => void) => void (server.signal = reload) }));
vi.mock('../../../lib/play/requests', async (original) => ({
  ...(await original<object>()),
  fetchPlayRequests: async () => [...server.requests],
  openPlayRequest: async (_key: unknown, _character: unknown, _version: unknown, stored: StoredPlayRequest) => server.bodies.get(stored.id) ?? null,
  deletePlayRequests: async (_character: string, ids: string[]) => void (server.requests = server.requests.filter((item) => !ids.includes(item.id))),
}));

const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: [4, 2, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [], uses: [], freeCasts: [] };
const key = new Uint8Array(32);
const link = { campaignId: 'c', characterId: 'bram' };

/** The section as the server holds it */
let stored: { value: CharacterPlayState; revision: number };
/** Why the next saves fail */
let failing: Error[] = [];
let view: { play: PlayStateStore };
let opened: { value: CharacterPlayState; handle: SectionHandle };

const store = async (value: CharacterPlayState, handle: SectionHandle): Promise<SectionHandle> => {
  const failure = failing.shift();
  if (failure) throw failure;
  if (handle.revision !== stored.revision) throw new CharacterApiError(409, 'changed');
  stored = { value, revision: handle.revision + 1 };
  return { ...handle, revision: stored.revision };
};
const render = () =>
  page.render(() => {
    const play = usePlayState({ keyVersion: 1, initial: opened.value, handle: opened.handle, limits, enabled: true, store });
    useOwnerPlayRequests({ link, stateKey: opened.handle, state: play.state, update: play.update, enabled: true, settled: play.settled, changedText: '' });
    view = { play };
  });
const open = () => {
  page.reset();
  opened = { value: stored.value, handle: { key, keyVersion: 1, revision: stored.revision } };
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
/** Another device of the player stores */
const elsewhere = (change: Partial<CharacterPlayState>) => void (stored = { value: { ...stored.value, ...change }, revision: stored.revision + 1 });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  server.requests = [];
  server.bodies.clear();
  failing = [];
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
});
