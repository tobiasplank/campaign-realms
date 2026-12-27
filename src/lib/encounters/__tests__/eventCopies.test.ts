/**
 * Someone who joins after a key change reads the fight from the copies a DM
 * role's browser made: the whole course or nothing of it, broken events as
 * everyone sees them, and never as a source for bookings.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropAllShared } from '../../api/shared';
import type { CampaignKeys } from '../../campaign/keys';
import { decryptCampaignMessage, encryptCampaignMessage } from '../../crypto/campaignCrypto';
import type { Identity } from '../../crypto/identity';

const key = (value: number) => new Uint8Array(32).fill(value);
const keysOf = { campaign: [key(1), key(2), key(3)], dm: [key(11), key(12), key(13)] };
/** What the reading browser holds: the current version and the older ones it was given */
const held = vi.hoisted(() => ({ campaign: 2, dm: 0, older: new Map<string, Uint8Array>() }));

vi.mock('../../campaign/keys', () => ({
  ensureCampaignKeys: async () => ({
    keys: {
      campaign: held.campaign ? { version: held.campaign, key: keysOf.campaign[held.campaign - 1] } : undefined,
      dm: held.dm ? { version: held.dm, key: keysOf.dm[held.dm - 1] } : undefined,
    },
  }),
  loadOlderCampaignKeys: async () => held.older,
}));

import { loadRunningEncounter, readsAll, readsWhole } from '../client';
import { booksFor } from '../pastFights';
import { copyOldEvents } from '../eventCopies';
import { checkCopies } from '../copyCheck';
import { CHECKS_PER_REQUEST, COPIES_PER_REQUEST } from '../copyLimits';
import { deriveState } from '../state';

const CAMPAIGN = '01a2425b-785b-7000-8000-0000000000c2';
const FIGHT = '01a2425b-785b-7000-8000-0000000000a2';
const [ME, DM, ANN] = ['2d834a32-df03-447e-9e1b-435f9c273ab4', '2d834a32-df03-447e-9e1b-435f9c273ab5', '2d834a32-df03-447e-9e1b-435f9c273ab6'];
const MINE = '01a2425b-785b-7000-8000-0000000000b1';
const identity = { userId: ME } as Identity;
const at = '2026-12-01T19:00:00Z';

type Scope = 'all' | 'gm';
interface Row { seq: number; authorId: string; scope: Scope; keyVersion: number; createdAt: string; iv: string; ciphertext: string }
interface CopyRow { seq: number; keyVersion: number; author: string; iv: string | null; ciphertext: string | null }
const server = { rows: [] as Row[], copies: [] as CopyRow[], dmIds: [DM] as string[], versions: { all: 2, gm: 1 }, caller: ME, asked: 0, posts: 0, refuse: 0, fresh: 0 };

const secret = (scope: Scope, version: number) => (scope === 'all' ? keysOf.campaign : keysOf.dm)[version - 1]!;
const add = async (event: object, { scope = 'all' as Scope, version = 1, author = DM, sealed = secret(scope, version) } = {}) => {
  const seq = server.rows.length + 1;
  server.rows.push({ seq, authorId: author, scope, keyVersion: version, createdAt: at, ...(await encryptCampaignMessage(sealed, { v: 1, event })) });
};

/** Behaves as the routes and copy_encounter_events do, as far as the browser notices */
async function respond(input: string, init?: RequestInit): Promise<Response> {
  const url = new URL(input, 'http://localhost');
  const params = url.searchParams;
  if (!url.pathname.endsWith('/encounter-copies')) {
    const after = params.get('known') === FIGHT ? Number(params.get('after')) : 0;
    const events = server.rows.filter((item) => item.seq > after && (item.scope === 'all' || server.dmIds.includes(ME)));
    return Response.json({ success: true, encounter: { id: FIGHT, startedAt: at, startedBy: null }, ended: null, paused: [], unbooked: [], pauses: [], after, events, dmIds: server.dmIds, owners: { [MINE]: ME } });
  }
  if (init?.method === 'POST') {
    server.posts++;
    if (server.refuse) return Response.json({ success: false, error: 'full' }, { status: server.refuse });
    const body = JSON.parse(String(init.body)) as { scope: Scope; keyVersion: number; copies: Omit<CopyRow, 'keyVersion' | 'author'>[] };
    if (body.keyVersion !== server.versions[body.scope]) return Response.json({ success: false, error: 'conflict' }, { status: 409 });
    if (body.copies.some((copy) => server.rows[copy.seq - 1]?.scope !== body.scope)) return Response.json({ success: false, error: 'invalid' }, { status: 400 });
    server.copies.push(...body.copies.map((copy) => ({ ...copy, keyVersion: body.keyVersion, author: server.caller })));
    return Response.json({ success: true, stored: body.copies.length });
  }
  if (params.has('check')) {
    const after = params.get('after');
    const checks = server.copies
      .map((copy, index) => ({ ...copy, id: String(index + 1), index }))
      .filter((copy) => copy.index >= Number(after ?? 0) && copy.author !== server.caller && copy.ciphertext !== null)
      .slice(0, CHECKS_PER_REQUEST)
      .map(({ id, index, seq, author, keyVersion, iv, ciphertext }) => {
        const row = server.rows[seq - 1]!;
        return { id, encounterId: FIGHT, seq, scope: row.scope, author: names.get(author) ?? null, settled: index < server.copies.length - server.fresh, copy: { keyVersion, iv, ciphertext }, event: { keyVersion: row.keyVersion, iv: row.iv, ciphertext: row.ciphertext } };
      });
    return Response.json({ success: true, checks });
  }
  if (params.has('old')) {
    const events = server.rows
      .filter((row) => row.seq > Number(params.get('after') ?? 0) && row.keyVersion < server.versions[row.scope])
      .filter((row) => !server.copies.some((copy) => copy.seq === row.seq && copy.keyVersion === server.versions[row.scope] && (copy.ciphertext !== null || copy.author === server.caller)))
      .slice(0, COPIES_PER_REQUEST)
      .map(({ seq, scope, keyVersion, iv, ciphertext }) => ({ encounterId: FIGHT, seq, scope, keyVersion, currentVersion: server.versions[scope], iv, ciphertext }));
    return Response.json({ success: true, events });
  }
  server.asked++;
  const latest = server.copies.length > 0 ? String(server.copies.length) : null;
  const readable = server.copies.filter((copy) => server.rows[copy.seq - 1]!.scope === 'all' || server.dmIds.includes(ME));
  return Response.json({ success: true, latest, copies: latest !== null && latest === params.get('known') ? null : readable.map(({ seq, keyVersion, iv, ciphertext }) => ({ seq, keyVersion, iv, ciphertext })) });
}

const names = new Map([[ANN, 'Ann'], [DM, 'Dora']]);
/** The browser of a DM role with every key */
const actAs = async <T>(caller: string, without: string[], act: (keys: Pick<CampaignKeys, 'keys'>) => Promise<T>): Promise<T> => {
  const mine = held.older;
  held.older = new Map(['campaign:1', 'campaign:2', 'dm:1', 'dm:2'].filter((name) => !without.includes(name)).map((name) => [name, secret(name.startsWith('dm') ? 'gm' : 'all', Number(name.at(-1)))]));
  server.caller = caller;
  const keys = { campaign: { version: server.versions.all, key: secret('all', server.versions.all) }, dm: { version: server.versions.gm, key: secret('gm', server.versions.gm) } };
  try {
    return await act({ keys } as Pick<CampaignKeys, 'keys'>);
  } finally {
    held.older = mine;
  }
};
/** It copies what is old */
const copyAs = (caller = DM, without: string[] = []) => actAs(caller, without, (keys) => copyOldEvents(CAMPAIGN, keys, identity));
/** It compares what others have copied */
const compareAs = (caller = DM, after: string | null = null, without: string[] = []) => actAs(caller, without, (keys) => checkCopies(CAMPAIGN, keys, identity, after));
/** Ann's device stores something for an event */
const annStores = async (seq: number, value: object, sealed = secret('all', 2)) => void server.copies.push({ seq, keyVersion: 2, author: ANN, ...(await encryptCampaignMessage(sealed, value)) });
const load = () => loadRunningEncounter(CAMPAIGN, identity);
const join = { t: 'join', combatants: [{ pid: 'a', name: 'Ada', side: 'players', kind: 'pc' }, { pid: 'b', name: 'Bandit', side: 'enemies', kind: 'monster' }] };

beforeEach(async () => {
  Object.assign(server, { rows: [], copies: [], dmIds: [DM], versions: { all: 2, gm: 1 }, caller: ME, asked: 0, posts: 0, refuse: 0, fresh: 0 });
  Object.assign(held, { campaign: 2, dm: 0, older: new Map() });
  vi.stubGlobal('fetch', respond);
  await add({ t: 'start', title: 'The bridge' });
  await add(join);
  await add({ t: 'inits', rolls: [{ pid: 'b', value: 15, mod: 0, dice: [15] }] }, { version: 2 });
});
afterEach(() => {
  dropAllShared();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('reading a fight from copies', () => {
  it('knows it in part until a DM role has copied it, then as everyone does', async () => {
    const part = await load();
    expect([readsAll(part), part.preparing, part.locked]).toEqual([false, true, 2]);
    expect(await copyAs()).toBe(2);
    const whole = await load();
    expect([readsAll(whole), readsWhole(whole), whole.preparing, whole.unreadable]).toEqual([true, false, undefined, 0]);
    expect(whole.events.map((item) => item.seq)).toEqual([1, 2, 3]);
    expect(deriveState(whole.events, whole.authority).combatants.map((item) => item.pid)).toEqual(['b', 'a']);
    expect([...whole.copied!]).toEqual([1, 2]);
    // Later events go on without asking for copies again
    const asked = server.asked;
    await add({ t: 'start', title: 'Later' }, { version: 2 });
    const later = await load();
    expect([later.events.length, readsAll(later), readsWhole(later), server.asked]).toEqual([4, true, false, asked]);
  });

  it('never shows a fight with a gap', async () => {
    await copyAs();
    server.copies = server.copies.slice(0, 1);
    const loaded = await load();
    expect([readsAll(loaded), loaded.events.length, loaded.preparing]).toEqual([false, 1, true]);
  });

  it('takes author, time and number from the event, never from the copy', async () => {
    await copyAs();
    expect((await load()).events[1]).toMatchObject({ seq: 2, authorId: DM, createdAt: at, scope: 'all' });
  });

  it('does not stop at events nobody can read', async () => {
    // A player's browser sends what it likes: one that doesn't open, one no parser knows
    await add({ t: 'start', title: 'x' }, { author: ANN, sealed: key(99) });
    await add({ t: 'nothing we know' }, { author: ANN });
    expect(await copyAs()).toBe(4);
    expect(server.copies.map((copy) => copy.ciphertext === null)).toEqual([false, false, true, false]);
    // Unchanged, although no parser takes it
    expect(await decryptCampaignMessage(secret('all', 2), server.copies[3]!.ciphertext!, server.copies[3]!.iv!)).toEqual({ v: 1, event: { t: 'nothing we know' } });
    const loaded = await load();
    expect([readsAll(loaded), loaded.unreadable, loaded.events.length]).toEqual([true, 2, 3]);
    // Marked events are done
    expect(await copyAs()).toBe(0);
  });

  it('prefers content over the mark of a DM role that could not open the event', async () => {
    await copyAs();
    server.copies.push({ seq: 1, keyVersion: 2, author: ANN, iv: null, ciphertext: null });
    const loaded = await load();
    expect([readsAll(loaded), loaded.unreadable]).toEqual([true, 0]);
  });

  it('never chooses between two copies that differ', async () => {
    await copyAs();
    server.copies.push({ seq: 1, keyVersion: 2, author: ANN, ...(await encryptCampaignMessage(secret('all', 2), { v: 1, event: { t: 'start', title: 'Another' } })) });
    const loaded = await load();
    expect([readsAll(loaded), loaded.preparing]).toEqual([false, undefined]);
  });

  it('is no source for whoever holds the old key', async () => {
    await copyAs();
    held.older = new Map([['campaign:1', keysOf.campaign[0]!]]);
    expect([readsWhole(await load()), server.asked]).toEqual([true, 0]);
  });

  it('stays in part when copies cannot be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) => (input.includes('encounter-copies') ? Promise.resolve(Response.json({}, { status: 500 })) : respond(input, init)));
    expect(readsAll(await load())).toBe(false);
  });
});

describe('booking after joining', () => {
  const hero = { t: 'join', combatants: [{ pid: 'm', name: 'Mira', side: 'players', kind: 'pc', characterId: MINE }] };
  const hit = { t: 'pchp', pid: 'm', change: 'damage', amount: 5 };

  it('is left to the DM roles when a copy speaks about the character', async () => {
    await add(hero);
    await add(hit);
    await copyAs();
    const loaded = await load();
    expect([readsAll(loaded), loaded.unreadable, deriveState(loaded.events, loaded.authority).pcEffects.length]).toEqual([true, 0, 1]);
    expect(booksFor(loaded, MINE)).toBe(false);
  });

  it('happens as always when only the time before is copied', async () => {
    await copyAs();
    await add(hero, { version: 2 });
    await add(hit, { version: 2 });
    const loaded = await load();
    expect(deriveState(loaded.events, loaded.authority).pcEffects.length).toBe(1);
    expect(booksFor(loaded, MINE)).toBe(true);
  });

  it('waits while events are missing', async () => {
    expect(booksFor(await load(), MINE)).toBe(false);
  });
});

describe('copying', () => {
  it('seals DM events only under the DM key', async () => {
    await add({ t: 'hp', pid: 'b', change: 'heal', amount: 1 }, { scope: 'gm' });
    server.versions.gm = 2;
    expect(await copyAs()).toBe(3);
    const copy = server.copies.find((item) => item.seq === 4)!;
    await expect(decryptCampaignMessage(secret('all', 2), copy.ciphertext!, copy.iv!)).rejects.toThrow();
    expect(await decryptCampaignMessage(secret('gm', 2), copy.ciphertext!, copy.iv!)).toMatchObject({ event: { t: 'hp' } });
  });

  it('leaves out what it holds no key of, without a mark', async () => {
    expect(await copyAs(DM, ['campaign:1'])).toBe(0);
    expect(server.copies).toEqual([]);
    expect(await copyAs(ANN)).toBe(2);
  });

  it('copies again after a second key change, from the events themselves', async () => {
    await copyAs();
    server.versions.all = 3;
    held.campaign = 3;
    expect(readsAll(await load())).toBe(false);
    expect(await copyAs()).toBe(3);
    server.copies = server.copies.filter((copy) => copy.keyVersion === 3);
    const loaded = await load();
    expect([readsAll(loaded), loaded.events.length]).toEqual([true, 3]);
  });

  it('stores nothing under a key that has just been replaced', async () => {
    const keys = { campaign: { version: 1, key: secret('all', 1) } };
    expect(await copyOldEvents(CAMPAIGN, { keys } as Pick<CampaignKeys, 'keys'>, identity)).toBe(0);
    expect(server.posts).toBe(0);
  });

  it('stops when the storage refuses, and goes on another time', async () => {
    server.refuse = 413;
    await expect(copyAs()).rejects.toMatchObject({ status: 413 });
    server.refuse = 0;
    expect(await copyAs()).toBe(2);
  });

  it('goes through more events than one request takes', async () => {
    for (let count = 0; count < COPIES_PER_REQUEST + 20; count++) await add({ t: 'start', title: `Title ${count}` });
    expect(await copyAs()).toBe(COPIES_PER_REQUEST + 22);
    expect(server.posts).toBe(2);
    expect(readsAll(await load())).toBe(true);
  });
});

describe('comparing what others have copied', () => {
  const truth = { v: 1, event: { t: 'start', title: 'The bridge' } };
  const lie = { v: 1, event: { t: 'start', title: 'Another' } };
  const annOf = { encounterId: FIGHT, author: 'Ann', full: false };
  const mine = () => server.copies.filter((copy) => copy.author === DM);

  it('names nobody for true copies and remembers how far it came', async () => {
    await copyAs(ANN);
    expect(await compareAs()).toEqual({ place: '2', seen: '2', differing: [] });
    expect(await compareAs(DM, '2')).toEqual({ place: '2', seen: '2', differing: [] });
    expect(server.posts).toBe(1);
  });

  it('names whose device stored something else, and newcomers no longer believe it', async () => {
    await annStores(1, lie);
    await annStores(2, { v: 1, event: join });
    expect((await load()).events[0]?.event).toMatchObject({ title: 'Another' });
    expect(await compareAs()).toEqual({ place: null, seen: '2', differing: [{ ...annOf, copyId: '1' }] });
    expect(mine().map((copy) => copy.seq)).toEqual([1]);
    dropAllShared();
    const loaded = await load();
    expect([readsAll(loaded), loaded.events.some((item) => item.seq === 1)]).toEqual([false, false]);
    // Until the DM role has read it, it is found again; afterwards not
    expect((await compareAs()).differing).toHaveLength(1);
    expect((await compareAs(DM, '2')).differing).toEqual([]);
  });

  it('names nobody when the same is only written down differently', async () => {
    await annStores(1, { event: { title: 'The bridge', t: 'start' }, v: 1 });
    expect((await compareAs()).differing).toEqual([]);
    expect(server.posts).toBe(0);
  });

  it('names nobody when it lacks the older key', async () => {
    await annStores(1, lie);
    expect(await compareAs(DM, null, ['campaign:1'])).toEqual({ place: '1', seen: '1', differing: [] });
    expect(server.posts).toBe(0);
  });

  it('names nobody when the event itself does not open', async () => {
    await add({ t: 'start', title: 'x' }, { author: ANN, sealed: key(99) });
    await annStores(4, lie);
    server.copies.push({ seq: 4, keyVersion: 2, author: ANN, iv: null, ciphertext: null });
    expect((await compareAs()).differing).toEqual([]);
    expect(server.posts).toBe(0);
  });

  it('puts a true copy beside one that does not open, and names nobody', async () => {
    await annStores(1, truth, key(99));
    await annStores(2, { v: 1, event: join });
    expect(readsAll(await load())).toBe(false);
    expect(await compareAs()).toEqual({ place: '2', seen: '2', differing: [] });
    dropAllShared();
    expect(readsAll(await load())).toBe(true);
  });

  it('names nobody once nobody reads the copy any more', async () => {
    await annStores(1, lie);
    // The fight has ended, or the key changes at this moment
    for (const status of [403, 409]) {
      server.refuse = status;
      expect(await compareAs()).toEqual({ place: '1', seen: '1', differing: [] });
    }
    server.refuse = 0;
    server.versions.all = 3;
    expect((await compareAs()).differing).toEqual([]);
    expect(mine()).toEqual([]);
  });

  it('goes on comparing while the storage is full, says so, and puts it right once there is room', async () => {
    await annStores(2, { v: 1, event: join });
    await annStores(1, lie);
    await annStores(2, lie);
    server.refuse = 413;
    expect(await compareAs()).toEqual({ place: '1', seen: '1', differing: [{ ...annOf, copyId: '2', full: true }] });
    expect(server.posts).toBe(2);
    server.refuse = 0;
    expect(await compareAs(DM, '1')).toEqual({ place: '1', seen: '3', differing: [{ ...annOf, copyId: '2' }] });
    expect(mine().map((copy) => copy.seq)).toEqual([1, 2]);
  });

  it('comes back to copies newer than the keys at hand', async () => {
    await annStores(1, truth);
    server.copies.push({ ...server.copies[0], keyVersion: 3 });
    await annStores(2, { v: 1, event: join });
    expect(await compareAs()).toEqual({ place: '1', seen: '1', differing: [] });
  });

  it('looks again at copies that were only just stored', async () => {
    await copyAs(ANN);
    server.fresh = 1;
    expect(await compareAs()).toEqual({ place: '1', seen: '1', differing: [] });
    await annStores(1, lie);
    expect(await compareAs()).toEqual({ place: '2', seen: '2', differing: [] });
    // The true copy is there already
    expect(mine()).toHaveLength(1);
    server.fresh = 0;
    expect((await compareAs(DM, '2')).differing).toEqual([{ ...annOf, copyId: '3' }]);
  });

  it('goes through more copies than one request brings, and names each device once', async () => {
    for (let count = 0; count < CHECKS_PER_REQUEST; count++) await annStores(1, truth);
    await annStores(1, lie);
    await annStores(2, lie);
    expect(await compareAs()).toEqual({ place: '50', seen: '52', differing: [{ ...annOf, copyId: '51' }] });
  });
});
