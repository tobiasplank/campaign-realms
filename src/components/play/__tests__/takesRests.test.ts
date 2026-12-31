/**
 * Rests of the group in the owner's browser, with the real hooks: each counts
 * once, in the order things happened, and the server hears of it only once
 * the sheet that holds it is stored.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterApiError, type SectionHandle } from '../../../lib/characters/client';
import type { PlayRequestBody, StoredPlayRequest } from '../../../lib/play/requests';
import { emptyPlayState, type CharacterPlayState, type PlayLimits } from '../../../lib/play/state';
import { catchUp } from '../../../lib/play/rebase';
import type { StartedRest } from '../../../lib/rests/take';
import { useOwnerPlayRequests, type RestTaker } from '../usePlayRequests';
import { fakeDocument } from './fakeReact';
import { usePlayState, type PlayStateStore } from '../usePlayState';

const page = await vi.hoisted(async () => (await import('./fakeReact')).fakePage());
const server = vi.hoisted(() => ({
  requests: [] as StoredPlayRequest[],
  bodies: new Map<string, PlayRequestBody>(),
  rests: [] as StartedRest[],
  told: [] as string[][],
  /** Damage of fights nobody booked yet, by when they stopped */
  fights: [] as { at: number; damage: number }[],
  /** How often asking for the rests fails */
  fails: 0,
  asked: 0,
  /** Whether the campaign keeps track of provisions, and how often asking for it fails */
  food: true,
  rulesFail: 0,
  signal: () => {},
  changed: () => {},
}));

vi.mock('react', async (original) => ({ ...(await original<object>()), ...page.hooks }));
vi.mock('../../../lib/ui/toast', () => ({ showToast: () => undefined }));
vi.mock('../../../lib/realtime/useRealtime', () => ({
  useRealtime: (_campaign: unknown, tables: readonly string[], reload: () => void) => {
    if (tables.includes('campaign_rests')) server.signal = reload;
    else server.changed = reload;
  },
}));
vi.mock('../../../lib/play/requests', async (original) => ({
  ...(await original<object>()),
  fetchPlayRequests: async () => [...server.requests],
  openPlayRequest: async (_key: unknown, _character: unknown, _version: unknown, stored: StoredPlayRequest) => server.bodies.get(stored.id) ?? null,
  deletePlayRequests: async (_character: string, ids: string[]) => void (server.requests = server.requests.filter((item) => !ids.includes(item.id))),
}));
vi.mock('../../../lib/rests/wire', () => ({
  fetchWaitingRests: async () => {
    server.asked++;
    if (server.fails-- > 0) throw new Error('down');
    return [...server.rests];
  },
  sendRestAction: async (_campaign: string, { ids }: { ids: string[] }) => {
    server.told.push(ids);
    server.rests = server.rests.filter((item) => !ids.includes(item.id));
  },
}));
vi.mock('../../../lib/campaign/supplyRulesPage', () => ({
  loadSupplies: async () => {
    if (server.rulesFail-- > 0) throw new Error('down');
    return { ammunition: true, food: server.food };
  },
}));
vi.mock('../../../lib/rests/waiting', async (original) => ({
  ...(await original<object>()),
  openWaitingRests: async (_campaign: unknown, _identity: unknown, rests: StartedRest[]) => rests,
  restFacts: (_character: unknown, supplies: { food: boolean }) => ({ trance: false, needs: supplies.food ? { food: 1, water: 1, conSave: 0 } : null, chooses: { short: false, long: true } }),
}));
vi.mock('../../../lib/rests/fightsBefore', () => ({
  fightEnds: async () => new Map([['fight', 1200]]),
  loadStoppedFights: async () => server.fights,
  bookStoppedFights: (state: CharacterPlayState, _limits: unknown, fights: typeof server.fights, until: number) => ({ ...state, damage: state.damage + fights.filter(({ at }) => at <= until).reduce((sum, { damage }) => sum + damage, 0) }),
}));

// Loaded ahead: under the stopped clock the first import would take no time at all
await Promise.all([import('../../../lib/rests/waiting'), import('../../../lib/rests/fightsBefore')]);

const limits: PlayLimits = { maxHp: 30, conModifier: 2, slots: [4, 2, 0, 0, 0, 0, 0, 0, 0], pact: null, hitDice: [{ die: 8, count: 3 }], uses: [], freeCasts: [] };
const key = new Uint8Array(32);
const A = '0b7a4c1e-52d8-4e6f-9a3b-71c5d2e8f604';
const B = '1c8b5d2f-63e9-4f70-8b4c-82d6e3f90715';
const link = { campaignId: 'c', characterId: 'mira' };
const taker = {} as unknown as RestTaker;
const long = (id: string, at: number): StartedRest => ({ id, at, minutes: 480 });

let stored: { value: CharacterPlayState; revision: number };
let failing: Error[] = [];
/** `handle` null: nobody has played this character yet */
let opened: { value: CharacterPlayState; handle: SectionHandle | null };
let view: { play: PlayStateStore; idle: boolean; rested: boolean };

const store = async (value: CharacterPlayState, before: SectionHandle | null): Promise<SectionHandle> => {
  const handle = before ?? { key, keyVersion: 1, revision: 0 };
  const failure = failing.shift();
  if (failure) throw failure;
  if (handle.revision !== stored.revision) throw new CharacterApiError(409, 'changed');
  stored = { value, revision: handle.revision + 1 };
  return { ...handle, revision: stored.revision };
};
const handle = () => ({ key, keyVersion: 1, revision: stored.revision });
const render = () =>
  page.render(() => {
    const play = usePlayState({ keyVersion: 1, initial: opened.value, handle: opened.handle, limits, enabled: true, store, rebase: async (local) => catchUp(local, { value: stored.value, handle: handle() }), onConflict: () => undefined });
    const asked = useOwnerPlayRequests({ link, stateKey: play.sectionKey, state: play.state, limits, update: play.update, taken: play.taken, enabled: true, settled: play.settled, changedText: '', rests: taker });
    view = { play, ...asked };
  });
const open = () => {
  page.reset();
  opened = { value: stored.value, handle: handle() };
  render();
};
const wait = async (ms: number) => {
  for (let passed = 0; passed < ms; passed += 100) {
    await vi.advanceTimersByTimeAsync(100);
    render();
  }
};
const dmChanges = (id: string, at: number, patch: Partial<CharacterPlayState>) => {
  server.requests.push({ id, kind: 'change', keyVersion: 1, iv: '', ciphertext: '', senderId: 'dm', createdAt: new Date(at).toISOString() });
  server.bodies.set(id, { kind: 'change', patch, at });
};

beforeEach(() => {
  vi.useFakeTimers();
  const kept = new Map<string, string>();
  const localStorage = { getItem: (name: string) => kept.get(name) ?? null, setItem: (name: string, value: string) => void kept.set(name, value), removeItem: (name: string) => void kept.delete(name) };
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout, localStorage }));
  vi.stubGlobal('document', fakeDocument());
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  Object.assign(server, { requests: [], rests: [], told: [], fights: [], fails: 0, asked: 0, food: true, rulesFail: 0 });
  server.bodies.clear();
  failing = [];
  stored = { value: { ...emptyPlayState(), damage: 12 }, revision: 3 };
});
afterEach(() => {
  page.reset();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a rest of the group', () => {
  it('makes hungry only where the campaign keeps track of provisions when it is booked', async () => {
    const hungry = { ...emptyPlayState(), damage: 12, sustenance: { food: 0, water: 0, fasting: 6 } };
    stored = { value: hungry, revision: 3 };
    server.rests = [long(A, 1000)];
    open();
    await wait(3000);
    expect(stored.value.exhaustion).toBeGreaterThan(0);

    stored = { value: hungry, revision: 3 };
    Object.assign(server, { rests: [long(B, 2000)], food: false });
    open();
    await wait(3000);
    expect(stored.value).toMatchObject({ damage: 0, groupRest: { id: B } });
    expect(stored.value.exhaustion).toBeUndefined();
  });

  it('waits while the rules can not be read', async () => {
    Object.assign(server, { rests: [long(A, 1000)], rulesFail: 1 });
    open();
    await wait(1000);
    expect([stored.value.damage, view.rested]).toEqual([12, false]);
    await wait(5000);
    expect([stored.value.damage, view.rested, server.told]).toEqual([0, true, [[A]]]);
  });

  it('that began while the player was away is taken over once', async () => {
    server.rests = [long(A, 1000)];
    open();
    expect(view.rested).toBe(false);
    await wait(3000);
    expect(stored.value).toMatchObject({ damage: 0, groupRest: { id: A, at: 1000 }, restWindow: { rest: 'long' } });
    expect([server.told, view.rested, view.idle]).toEqual([[[A]], true, true]);
  });

  it('counts for a character nobody has played yet', async () => {
    stored = { value: emptyPlayState(), revision: 0 };
    server.rests = [long(A, 1000)];
    page.reset();
    opened = { value: stored.value, handle: null };
    render();
    await wait(3000);
    expect(stored).toMatchObject({ revision: 1, value: { groupRest: { id: A, at: 1000 } } });
    expect([server.told, view.rested, view.idle]).toEqual([[[A]], true, true]);
    // The state is there now, so changes of DM roles reach it
    dmChanges('later', 5000, { damage: 4 });
    server.changed();
    await wait(3000);
    expect(stored.value.damage).toBe(4);
  });

  it('reaches an open sheet', async () => {
    open();
    await wait(1000);
    server.rests = [long(A, 1000)];
    server.signal();
    render();
    expect(view.rested).toBe(false);
    await wait(3000);
    expect([stored.value.damage, view.rested]).toEqual([0, true]);
  });

  it('heals what came before it and not what came after', async () => {
    server.rests = [long(A, 2000)];
    server.fights = [{ at: 1500, damage: 9 }, { at: 2500, damage: 9 }];
    dmChanges('early', 1000, { damage: 20 });
    dmChanges('late', 3000, { damage: 4 });
    open();
    await wait(3000);
    expect(stored.value.damage).toBe(4);
    server.requests = [];
    stored = { value: { ...emptyPlayState(), damage: 1 }, revision: 9 };
    server.rests = [long(B, 2000)];
    open();
    await wait(3000);
    expect(stored.value.damage).toBe(0);
  });

  it('comes after a fight before it that a DM role handed over later', async () => {
    server.rests = [long(A, 2000)];
    dmChanges('late', 3000, { damage: 4 });
    dmChanges('handed', 4000, { damage: 20 });
    server.bodies.set('handed', { kind: 'change', patch: { damage: 20 }, at: 4000, fight: 'fight' });
    open();
    await wait(3000);
    expect(stored.value.damage).toBe(4);
  });

  it('is only reported once the sheet is stored', async () => {
    failing = [new CharacterApiError(500, 'down')];
    server.rests = [long(A, 1000)];
    open();
    await wait(1200);
    expect(server.told).toEqual([]);
    // The page is closed before the next try
    open();
    await wait(3000);
    expect([stored.value.damage, server.told]).toEqual([0, [[A]]]);
  });

  it('the sheet holds already is only reported', async () => {
    stored = { value: { ...stored.value, groupRest: { id: A, at: 1000 } }, revision: 4 };
    server.rests = [long(A, 1000)];
    server.fights = [{ at: 500, damage: 9 }];
    open();
    await wait(3000);
    expect([stored.value.damage, stored.revision, server.told]).toEqual([12, 4, [[A]]]);
  });

  it('that is gone by the time the player comes back leaves the sheet as it is', async () => {
    dmChanges('late', 3000, { damage: 4 });
    open();
    await wait(3000);
    expect([view.rested, view.idle, stored.value.damage, stored.value.groupRest ?? null, server.told]).toEqual([true, true, 4, null, []]);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('that goes while the page is open holds nothing up', async () => {
    server.fails = 1;
    server.rests = [long(A, 1000)];
    open();
    await wait(1000);
    server.rests = [];
    server.signal();
    await wait(4000);
    expect([view.rested, view.idle, stored.value.damage, server.told]).toEqual([true, true, 12, []]);
  });

  it('is asked for again after a failure, and only after a signal about rests', async () => {
    server.fails = 1;
    server.rests = [long(A, 1000)];
    open();
    await wait(1000);
    expect([view.rested, stored.value.damage]).toEqual([false, 12]);
    await wait(3000);
    expect([view.rested, stored.value.damage, server.asked]).toEqual([true, 0, 2]);
  });
});
