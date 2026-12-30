/**
 * A browser that lacks a key of a fight knows only a part of it: it books,
 * reports and confirms nothing until the key arrives, and a DM role can still
 * end the fight.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropAllShared } from '../../api/shared';
import type { CampaignKeys } from '../../campaign/keys';
import { encryptCampaignMessage } from '../../crypto/campaignCrypto';
import type { Identity } from '../../crypto/identity';

const oldKey = new Uint8Array(32).fill(1);
const newKey = new Uint8Array(32).fill(2);
const dmKey = new Uint8Array(32).fill(3);
const held = vi.hoisted(() => ({ campaign: true, dm: false, older: new Map<string, Uint8Array>() }));
const saved = vi.hoisted(() => ({ count: 0 }));

vi.mock('../../campaign/keys', () => ({
  ensureCampaignKeys: async () => ({ keys: { campaign: held.campaign ? { version: 2, key: newKey } : undefined, dm: held.dm ? { version: 1, key: dmKey } : undefined } }),
  loadOlderCampaignKeys: async () => held.older,
}));
vi.mock('../notes', () => ({ loadEncounterNotes: async () => new Map() }));
vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<object>()),
  saveCampaignContent: async () => {
    saved.count++;
  },
}));

import { loadRunningEncounter, readsCourse, readsWhole, type LoadedEncounter, type PausedFight, type UnbookedFight } from '../client';
import { loadPausedEncounter } from '../pastFights';
import { finishEncounter, movesCourse } from '../sending';
import { fightsToBook } from '../fightsToBook';
import { storeReport } from '../reports';
import { endTurn, secretRoll } from '../complications';
import type { EncounterEvent, PublicEvent } from '../events';
import { deriveState } from '../state';

const CAMPAIGN = '01a2425b-785b-7000-8000-0000000000c1';
const FIGHT = '01a2425b-785b-7000-8000-0000000000a1';
const ME = '2d834a32-df03-447e-9e1b-435f9c273ab4';
const identity = { userId: ME } as Identity;
const at = '2026-12-01T19:00:00Z';

const server = { damaged: false, dmIds: [] as string[], posts: [] as string[] };

async function respond(input: string, init?: RequestInit): Promise<Response> {
  // Nobody has made copies (eventCopies.test.ts)
  if (input.includes('/encounter-copies')) return Response.json({ success: true, latest: null, copies: [] });
  if (init?.method === 'POST') {
    server.posts.push((JSON.parse(String(init.body)) as { action: string }).action);
    return Response.json({ success: true, seq: 4 });
  }
  const seal = async (seq: number, scope: 'all' | 'gm', keyVersion: number, key: Uint8Array, event: object) => ({ seq, authorId: null, scope, keyVersion, createdAt: at, ...(await encryptCampaignMessage(key, { v: 1, event })) });
  const all = [
    await seal(1, 'all', 1, oldKey, { t: 'start', title: 'Before' }),
    await seal(2, 'gm', 1, dmKey, { t: 'hp', pid: 'a', change: 'heal', amount: 1 }),
    await seal(3, 'all', 2, newKey, server.damaged ? { t: 'nothing we know' } : { t: 'start', title: 'After' }),
  ];
  const url = new URL(input, 'http://localhost');
  const after = url.searchParams.get('known') === FIGHT ? Number(url.searchParams.get('after')) : 0;
  const events = all.filter((item) => item.seq > after && (item.scope === 'all' || server.dmIds.includes(ME)));
  return Response.json({ success: true, encounter: { id: FIGHT, startedAt: at, startedBy: null }, ended: null, paused: [], unbooked: [], pauses: [], after, events, dmIds: server.dmIds, owners: {} });
}

beforeEach(() => {
  Object.assign(server, { damaged: false, dmIds: [], posts: [] });
  Object.assign(held, { campaign: true, dm: false, older: new Map() });
  saved.count = 0;
  vi.stubGlobal('fetch', respond);
});
afterEach(() => {
  dropAllShared();
  vi.unstubAllGlobals();
});

describe('whether a browser reads the whole fight', () => {
  it('does not without the key of an earlier version, and does once it arrives', async () => {
    const part = await loadRunningEncounter(CAMPAIGN, identity);
    expect([readsWhole(part), part.unreadable]).toEqual([false, 1]);
    held.older = new Map([['campaign:1', oldKey]]);
    const whole = await loadRunningEncounter(CAMPAIGN, identity);
    expect([readsWhole(whole), whole.unreadable, whole.events.length]).toEqual([true, 0, 2]);
  });

  it('does although an event is damaged, which nobody can read', async () => {
    server.damaged = true;
    held.older = new Map([['campaign:1', oldKey]]);
    const loaded = await loadRunningEncounter(CAMPAIGN, identity);
    expect([readsWhole(loaded), loaded.unreadable]).toEqual([true, 1]);
  });

  it('needs the DM key as well on the device of a DM role', async () => {
    server.dmIds = [ME];
    held.older = new Map([['campaign:1', oldKey]]);
    expect(readsWhole(await loadRunningEncounter(CAMPAIGN, identity))).toBe(false);
    held.dm = true;
    expect(readsWhole(await loadRunningEncounter(CAMPAIGN, identity))).toBe(true);
  });

  it('knows the course of the fight without the DM key, not without a campaign key', async () => {
    server.dmIds = [ME];
    expect(readsCourse(await loadRunningEncounter(CAMPAIGN, identity))).toBe(false);
    held.older = new Map([['campaign:1', oldKey]]);
    const loaded = await loadRunningEncounter(CAMPAIGN, identity);
    expect([readsCourse(loaded), readsWhole(loaded)]).toEqual([true, false]);
  });

  it('opens a paused fight again when a key arrives', async () => {
    server.dmIds = [ME];
    held.older = new Map([['campaign:1', oldKey]]);
    const paused = { id: FIGHT, startedAt: at, pausedAt: at };
    const part = await loadPausedEncounter(CAMPAIGN, paused, identity);
    expect(readsWhole(part)).toBe(false);
    // Copies may arrive for what is locked, so it is asked for again
    expect(await loadPausedEncounter(CAMPAIGN, paused, identity)).not.toBe(part);
    held.dm = true;
    const whole = await loadPausedEncounter(CAMPAIGN, paused, identity);
    expect(readsWhole(whole)).toBe(true);
    // Nothing more to come
    expect(await loadPausedEncounter(CAMPAIGN, paused, identity)).toBe(whole);
  });
});

describe('what waits for the key', () => {
  const fight = (locked: number, id?: string): LoadedEncounter => ({ encounter: id ? { id, startedAt: at, startedBy: null } : null, ended: null, loot: null, lootSkipped: null, paused: [], unbooked: [], events: [], authority: { dmIds: new Set(), owners: new Map() }, unreadable: locked, locked, lockedPublic: locked });
  const paused = (id: string, day: number, locked = 0): PausedFight => ({ id, startedAt: at, pausedAt: `2026-12-0${day}T20:00:00Z`, loaded: fight(locked) });
  const unbooked = (id: string, day: number, locked = 0): UnbookedFight => ({ id, characterId: 'x', startedAt: at, endedAt: `2026-12-0${day}T20:00:00Z`, lastSeq: 3, loaded: fight(locked) });
  const ids = (input: Parameters<typeof fightsToBook>[1]) => fightsToBook('c1', input).map((item) => item.id);

  it('books in the order the fights stopped, the running one last', () => {
    expect(ids({ loaded: fight(0, 'running'), paused: [paused('p3', 3), paused('p1', 1)], unbooked: [unbooked('u2', 2)] })).toEqual(['p1', 'u2', 'p3', 'running']);
  });

  it('leaves out only the fights a key is missing for', () => {
    expect(ids({ loaded: fight(1, 'running'), paused: [paused('p1', 1), paused('p3', 3, 2)], unbooked: [unbooked('u2', 2, 1), unbooked('u4', 4)] })).toEqual(['p1', 'u4']);
  });

  it('writes the fight report only from the whole fight', async () => {
    const keys = {} as CampaignKeys;
    expect(await storeReport(CAMPAIGN, FIGHT, keys, identity)).toBe('incomplete');
    expect(saved.count).toBe(0);
    held.older = new Map([['campaign:1', oldKey]]);
    expect(await storeReport(CAMPAIGN, FIGHT, keys, identity)).toBe('stored');
    expect(saved.count).toBe(1);
  });
});

describe('ending a fight', () => {
  const keysWith = (campaign: boolean) => ({ keys: campaign ? { campaign: { version: 2, key: newKey } } : {} }) as CampaignKeys;

  it('sends the end with its values, then ends the fight', async () => {
    await finishEncounter(CAMPAIGN, FIGHT, keysWith(true), { result: 'victory', xp: 50 });
    expect(server.posts).toEqual(['append', 'end']);
  });

  it('works without the campaign key', async () => {
    await finishEncounter(CAMPAIGN, FIGHT, keysWith(false), {});
    expect(server.posts).toEqual(['end']);
  });
});

describe('moving a fight on without its course', () => {
  it('would roll anew for everyone, so it is not sent', () => {
    const DM = 'dm';
    const authority = { dmIds: new Set([DM]), owners: new Map<string, string>() };
    const made: PublicEvent[] = [
      { t: 'join', combatants: [{ pid: 'a', name: 'Ada', side: 'players', kind: 'pc' }, { pid: 'b', name: 'Bandit', side: 'enemies', kind: 'monster' }] },
      { t: 'inits', rolls: [{ pid: 'a', value: 5, mod: 0, dice: [5] }, { pid: 'b', value: 15, mod: 0, dice: [15] }] },
      { t: 'turn', pid: 'b', round: 3 },
    ];
    const events = made.map((event, index): EncounterEvent => ({ seq: index + 1, authorId: DM, scope: 'all', createdAt: at, event }));
    expect(deriveState(events, authority)).toMatchObject({ round: 3, turn: 'b' });
    // Only the names are readable: the fight looks as if it had not begun
    const rolls: PublicEvent = { t: 'inits', rolls: [{ pid: 'a', value: 19, mod: 0, dice: [19] }, { pid: 'b', value: 2, mod: 0, dice: [2] }] };
    const known = [events[0]!, { ...events[0]!, seq: 4, event: rolls }];
    const begin = endTurn(deriveState(known, authority))[0]!;
    expect(begin).toMatchObject({ t: 'turn', pid: 'a', round: 1 });
    // The turn names the one it ends and is refused, the rolls are not
    const after = deriveState([...events, known[1]!, { ...events[0]!, seq: 5, event: begin }], authority);
    expect(after).toMatchObject({ round: 3, turn: 'b' });
    expect(after.combatants.map((item) => [item.pid, item.initiative])).toEqual([['a', 19], ['b', 2]]);
    expect(movesCourse([{ scope: 'all', event: rolls }])).toBe(true);
    expect(movesCourse([{ scope: 'all', event: begin }])).toBe(true);
    // Nor a die rolled in secret by hand, for a round that may be long over
    expect(movesCourse([{ scope: 'gm', event: secretRoll(1) }])).toBe(true);
    expect(movesCourse([{ scope: 'all', event: { t: 'end' } }])).toBe(false);
    expect(movesCourse([{ scope: 'all', event: { t: 'pchp', pid: 'a', change: 'damage', amount: 3 } }])).toBe(false);
  });
});
