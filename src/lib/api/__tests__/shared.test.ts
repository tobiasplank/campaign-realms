import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '../request';
import { dropAllShared, FRESH_MS, setCampaignLive, shared, sharedChanged, watchChanges } from '../shared';

const CAMPAIGN = '00000000-0000-7000-8000-000000000001';
const OTHER = '00000000-0000-7000-8000-000000000002';
const options = { campaignId: CAMPAIGN, tables: ['campaign_content', 'campaign_members'] as const };

describe('shared loads', () => {
  let asked = 0;
  const load = (more: { writes?: readonly string[] } = {}) => shared('list', { ...options, ...more }, async () => ++asked);
  const write = async (url: string, status = 200) => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status }));
    await apiFetch(url, { method: 'POST' });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    asked = 0;
    setCampaignLive(CAMPAIGN, true);
  });
  afterEach(() => {
    dropAllShared();
    setCampaignLive(CAMPAIGN, false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('asks once for callers of the same moment and for later ones while the load is fresh', async () => {
    expect(await Promise.all([load(), load()])).toEqual([1, 1]);
    expect(await load()).toBe(1);
    vi.advanceTimersByTime(FRESH_MS);
    expect(await load()).toBe(2);
  });

  it('tells long work of signals and named writes, once each, and of everything without a live stream', async () => {
    const watch = watchChanges({ ...options, writes: ['content'] });
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.changed()).toBe(false);
    sharedChanged({ table: 'campaign_members', op: 'DELETE', campaign: CAMPAIGN });
    expect([watch.changed(), watch.changed()]).toEqual([true, false]);
    await write(`/api/campaigns/${CAMPAIGN}/map-files`);
    expect(watch.changed()).toBe(false);
    await write(`/api/campaigns/${CAMPAIGN}/content`);
    expect(watch.changed()).toBe(true);
    setCampaignLive(CAMPAIGN, false);
    watch.changed();
    await vi.advanceTimersByTimeAsync(0);
    expect(watch.changed()).toBe(true);
    watch.stop();
  });

  it('keeps nothing once loaded without a live stream', async () => {
    setCampaignLive(CAMPAIGN, false);
    expect(await Promise.all([load(), load()])).toEqual([1, 1]);
    expect(await load()).toBe(2);
  });

  it('asks again after a signal of its tables, also for a load still running', async () => {
    const running = load();
    sharedChanged({ table: 'campaign_content', op: 'UPDATE', campaign: CAMPAIGN });
    expect(await load()).toBe(2);
    expect(await running).toBe(1);
    // The older load must not replace the newer one when it arrives
    expect(await load()).toBe(2);
    sharedChanged({ table: 'campaign_messages', op: 'INSERT', campaign: CAMPAIGN });
    sharedChanged({ table: 'campaign_content', op: 'INSERT', campaign: OTHER });
    expect(await load()).toBe(2);
  });

  it('asks again after the stream was lost', async () => {
    await load();
    setCampaignLive(CAMPAIGN, false);
    setCampaignLive(CAMPAIGN, true);
    expect(await load()).toBe(2);
  });

  it('asks again after this page wrote, except for writes that change nothing shared', async () => {
    await load();
    await write(`/api/campaigns/${CAMPAIGN}/messages`);
    await write(`/api/campaigns/${OTHER}/content/x`);
    expect(await load()).toBe(1);
    await write(`/api/campaigns/${CAMPAIGN}/content/x`);
    expect(await load()).toBe(2);
    await write('/api/characters/x/handover');
    expect(await load()).toBe(3);
  });

  it('ends the use after a refused write, whatever the route', async () => {
    await load({ writes: ['keys'] });
    await write(`/api/campaigns/${CAMPAIGN}/content/x`);
    expect(await load({ writes: ['keys'] })).toBe(1);
    await write(`/api/campaigns/${CAMPAIGN}/content/x`, 409);
    expect(await load({ writes: ['keys'] })).toBe(2);
  });

  it('never hands out a failed load', async () => {
    await expect(shared('list', options, () => Promise.reject(new Error('offline')))).rejects.toThrow('offline');
    expect(await load()).toBe(1);
  });
});
