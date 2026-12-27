/**
 * A page asks only for events after the last one it knows and keeps those it
 * opened (package S4 of documentation/20261223_audit_2a_fixplan.md).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encryptCampaignMessage } from '../../crypto/campaignCrypto';
import type { Identity } from '../../crypto/identity';

const campaignKey = new Uint8Array(32).fill(1);
const dmKey = new Uint8Array(32).fill(2);
const held = vi.hoisted(() => ({ dm: false, asked: 0 }));

vi.mock('../../campaign/keys', () => ({
  ensureCampaignKeys: async () => {
    held.asked++;
    return { keys: { campaign: { version: 1, key: campaignKey }, dm: held.dm ? { version: 1, key: dmKey } : null } };
  },
  loadOlderCampaignKeys: async () => new Map(),
}));

import { dropAllShared } from '../../api/shared';
import { loadRunningEncounter, type LootHandedOut } from '../client';
import { loadPausedEncounter } from '../pastFights';
import { stateOf } from '../openedFights';

const CAMPAIGN = '01a2425b-785b-7000-8000-0000000000c1';
const FIGHT = '01a2425b-785b-7000-8000-0000000000a1';
const NEXT = '01a2425b-785b-7000-8000-0000000000a2';
const ME = '2d834a32-df03-447e-9e1b-435f9c273ab4';
const identity = { userId: ME } as Identity;
const at = '2026-12-01T19:00:00Z';

interface Stored {
  seq: number;
  scope: 'all' | 'gm';
  title: string;
}

/** A server with one fight that answers like the route */
const server = { fight: FIGHT, status: 'running' as 'running' | 'ended' | 'paused', events: [] as Stored[], dmIds: [] as string[], old: false, loot: null as LootHandedOut | null };
let queries: string[] = [];
let sent: number[] = [];

async function respond(input: string): Promise<Response> {
  const url = new URL(input, 'http://localhost');
  // Nobody has made copies (eventCopies.test.ts)
  if (url.pathname.endsWith('/encounter-copies')) return Response.json({ success: true, latest: null, copies: [] });
  queries.push(url.search);
  const wanted = url.searchParams.get('encounter');
  const shown = wanted ?? (server.status === 'paused' ? null : server.fight);
  const after = !server.old && shown !== null && url.searchParams.get('known') === shown ? Number(url.searchParams.get('after')) : 0;
  const isDm = server.dmIds.includes(ME);
  const rows = shown === null ? [] : server.events.filter((item) => item.seq > after && (item.scope === 'all' || isDm));
  sent.push(rows.length);
  const events = await Promise.all(
    rows.map(async ({ seq, scope, title }) => ({ seq, authorId: null, scope, keyVersion: 1, createdAt: at, ...(await encryptCampaignMessage(scope === 'all' ? campaignKey : dmKey, { v: 1, event: scope === 'all' ? { t: 'start', title } : { t: 'hp', pid: 'a', change: 'heal', amount: 1 } })) })),
  );
  const row = { id: server.fight, startedAt: at, startedBy: null };
  const body = {
    success: true,
    encounter: server.status === 'running' && !wanted ? row : null,
    ended: server.status === 'ended' ? { ...row, endedAt: at } : null,
    paused: server.status === 'paused' ? [{ id: server.fight, startedAt: at, pausedAt: at }] : [],
    unbooked: [],
    ...(server.loot ? { loot: server.loot } : {}),
    pauses: [],
    ...(server.old ? {} : { after }),
    events,
    dmIds: server.dmIds,
    owners: {},
  };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

const add = (scope: 'all' | 'gm' = 'all') => {
  const seq = server.events.length + 1;
  server.events.push({ seq, scope, title: `Event ${seq}` });
};
const seqs = (events: readonly { seq: number }[]) => events.map((item) => item.seq);

beforeEach(() => {
  Object.assign(server, { fight: FIGHT, status: 'running', events: [], dmIds: [], old: false, loot: null });
  Object.assign(held, { dm: false, asked: 0 });
  queries = [];
  sent = [];
  add();
  add();
  vi.stubGlobal('fetch', (input: string) => respond(input));
});
afterEach(() => {
  dropAllShared();
  vi.unstubAllGlobals();
});

describe('loading a fight again', () => {
  it('learns when its loot was handed out, and does without the answer of an older server', async () => {
    server.status = 'ended';
    expect((await loadRunningEncounter(CAMPAIGN, identity)).loot).toBeNull();
    server.loot = { distributionId: NEXT, at };
    expect((await loadRunningEncounter(CAMPAIGN, identity)).loot).toEqual({ distributionId: NEXT, at });
  });

  it('asks only for events after the last known one and keeps the others', async () => {
    const first = await loadRunningEncounter(CAMPAIGN, identity);
    add();
    const second = await loadRunningEncounter(CAMPAIGN, identity);
    expect(sent).toEqual([2, 1]);
    expect(queries[1]).toBe(`?known=${FIGHT}&after=2`);
    expect(seqs(second.events)).toEqual([1, 2, 3]);
    expect(second.events[0]).toBe(first.events[0]);
    // The list somebody still holds is not changed
    expect(seqs(first.events)).toEqual([1, 2]);
  });

  it('opens nothing and derives nothing again when nothing happened', async () => {
    const first = await loadRunningEncounter(CAMPAIGN, identity);
    const asked = held.asked;
    const second = await loadRunningEncounter(CAMPAIGN, identity);
    expect(held.asked).toBe(asked);
    expect(second.events).toBe(first.events);
    expect(stateOf(second)).toBe(stateOf(first));
  });

  it('derives the state again when roles changed', async () => {
    const first = await loadRunningEncounter(CAMPAIGN, identity);
    server.dmIds = ['5d834a32-df03-447e-9e1b-435f9c273ab4'];
    const second = await loadRunningEncounter(CAMPAIGN, identity);
    expect(second.events).toBe(first.events);
    expect(second.authority.dmIds.size).toBe(1);
    expect(stateOf(second)).not.toBe(stateOf(first));
  });

  it('asks for all events again once the reader becomes or stops being a DM role', async () => {
    add('gm');
    add();
    expect(seqs((await loadRunningEncounter(CAMPAIGN, identity)).events)).toEqual([1, 2, 4]);
    server.dmIds = [ME];
    held.dm = true;
    expect(seqs((await loadRunningEncounter(CAMPAIGN, identity)).events)).toEqual([1, 2, 3, 4]);
    server.dmIds = [];
    held.dm = false;
    expect(seqs((await loadRunningEncounter(CAMPAIGN, identity)).events)).toEqual([1, 2, 4]);
  });

  it('opens earlier events in their order when their key arrives later', async () => {
    server.dmIds = [ME];
    server.events = [];
    add();
    add('gm');
    add();
    const waiting = await loadRunningEncounter(CAMPAIGN, identity);
    expect([seqs(waiting.events), waiting.unreadable]).toEqual([[1, 3], 1]);
    held.dm = true;
    const complete = await loadRunningEncounter(CAMPAIGN, identity);
    expect([seqs(complete.events), complete.unreadable, sent[1]]).toEqual([[1, 2, 3], 0, 0]);
  });

  it('starts from the beginning for another fight', async () => {
    await loadRunningEncounter(CAMPAIGN, identity);
    server.fight = NEXT;
    server.events = [];
    add();
    const next = await loadRunningEncounter(CAMPAIGN, identity);
    expect([next.encounter?.id, seqs(next.events)]).toEqual([NEXT, [1]]);
  });

  it('keeps the events when the fight ends or pauses', async () => {
    await loadRunningEncounter(CAMPAIGN, identity);
    server.status = 'ended';
    const ended = await loadRunningEncounter(CAMPAIGN, identity);
    expect([ended.encounter, ended.ended?.id, seqs(ended.events)]).toEqual([null, FIGHT, [1, 2]]);
    server.status = 'paused';
    const none = await loadRunningEncounter(CAMPAIGN, identity);
    expect([none.events.length, none.paused.length]).toEqual([0, 1]);
    const paused = await loadPausedEncounter(CAMPAIGN, none.paused[0], identity);
    expect(seqs(paused.events)).toEqual([1, 2]);
    expect(sent).toEqual([2, 0, 0, 0]);
  });

  it('reads the whole answer of a server that sends everything', async () => {
    server.old = true;
    await loadRunningEncounter(CAMPAIGN, identity);
    add();
    expect(seqs((await loadRunningEncounter(CAMPAIGN, identity)).events)).toEqual([1, 2, 3]);
  });

  it('forgets opened events with the keys', async () => {
    await loadRunningEncounter(CAMPAIGN, identity);
    dropAllShared();
    await loadRunningEncounter(CAMPAIGN, identity);
    expect(sent).toEqual([2, 2]);
  });

  it('does not go back when an overtaken answer arrives last', async () => {
    const slow = loadRunningEncounter(CAMPAIGN, identity);
    await slow;
    add();
    const [early, late] = await Promise.all([loadRunningEncounter(CAMPAIGN, identity), loadRunningEncounter(CAMPAIGN, identity)]);
    expect([seqs(early.events), seqs(late.events)]).toEqual([[1, 2, 3], [1, 2, 3]]);
    expect(seqs((await loadRunningEncounter(CAMPAIGN, identity)).events)).toEqual([1, 2, 3]);
  });
});
