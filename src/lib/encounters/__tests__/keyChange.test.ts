/**
 * A member who leaves during a pause changes the campaign key: events from
 * before keep the old key version, later ones use the new one, and both are
 * read in one fight (plan 20261221_plan_next_stage/02_interface_polish.md, 4.4).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { encryptCampaignMessage } from '../../crypto/campaignCrypto';
import type { Identity } from '../../crypto/identity';

const oldKey = new Uint8Array(32).fill(1);
const newKey = new Uint8Array(32).fill(2);
const older = vi.hoisted(() => ({ keys: new Map<string, Uint8Array>() }));

vi.mock('../../campaign/keys', () => ({
  ensureCampaignKeys: async () => ({ keys: { campaign: { version: 2, key: newKey }, dm: null } }),
  loadOlderCampaignKeys: async () => older.keys,
}));

import { loadRunningEncounter } from '../client';

const CAMPAIGN = '01a2425b-785b-7000-8000-0000000000c1';
const FIGHT = '01a2425b-785b-7000-8000-0000000000a1';
const identity = {} as unknown as Identity;

async function answer(): Promise<Response> {
  const seal = async (seq: number, key: Uint8Array, keyVersion: number, title: string) => ({
    seq,
    authorId: null,
    scope: 'all',
    keyVersion,
    createdAt: '2026-12-01T19:00:00Z',
    ...(await encryptCampaignMessage(key, { v: 1, event: { t: 'start', title } })),
  });
  const events = [await seal(1, oldKey, 1, 'Before'), await seal(2, newKey, 2, 'After')].map(({ seq, authorId, scope, keyVersion, iv, ciphertext, createdAt }) => ({ seq, authorId, scope, keyVersion, iv, ciphertext, createdAt }));
  const body = {
    success: true,
    encounter: { id: FIGHT, startedAt: '2026-12-01T19:00:00Z', startedBy: null },
    ended: null,
    paused: [],
    unbooked: [],
    pauses: [{ seq: 1, pausedAt: '2026-12-01T20:00:00Z', resumedAt: '2026-12-08T18:00:00Z', dmIds: [], owners: {} }],
    events,
    dmIds: [],
    owners: {},
  };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
}

afterEach(() => vi.unstubAllGlobals());

describe('a fight across a key change', () => {
  it('reads events of the old and the new key', async () => {
    older.keys = new Map([['campaign:1', oldKey]]);
    const response = await answer();
    vi.stubGlobal('fetch', async () => response);
    const loaded = await loadRunningEncounter(CAMPAIGN, identity);
    expect(loaded.unreadable).toBe(0);
    expect(loaded.events.map((entry) => entry.event)).toEqual([{ t: 'start', title: 'Before' }, { t: 'start', title: 'After' }]);
    expect(loaded.authority.pauses).toHaveLength(1);
  });

  it('counts events as unreadable for a reader without the old key', async () => {
    older.keys = new Map();
    const response = await answer();
    vi.stubGlobal('fetch', async () => response);
    const loaded = await loadRunningEncounter(CAMPAIGN, identity);
    expect(loaded.unreadable).toBe(1);
    expect(loaded.events).toHaveLength(1);
  });
});
