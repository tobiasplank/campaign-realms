/** The history as the server sends it: what became of each fight's loot, and refusing what is not one */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseLoaded } from '../client';
import { loadPastFights, skipFightLoot } from '../pastFights';

const CAMPAIGN = '0190aaaa-0000-7000-8000-000000000001';
const FIGHT = '0190aaaa-0000-7000-8000-000000000002';
const at = '2026-12-29T21:00:00Z';
const answers = (body: unknown, status = 200) => {
  const asked = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', asked);
  return asked;
};
afterEach(() => vi.unstubAllGlobals());

describe('the loot of past fights', () => {
  const fights = [{ id: FIGHT, startedAt: at, endedAt: at, tracked: true }];
  it('comes with the history', async () => {
    answers({ success: true, fights, unconfirmed: [], loot: [{ id: FIGHT, at, skipped: true }] });
    expect((await loadPastFights(CAMPAIGN)).loot).toEqual([{ id: FIGHT, at, skipped: true }]);
  });
  it('is refused when it is malformed', async () => {
    answers({ success: true, fights, unconfirmed: [], loot: [{ id: FIGHT, at, skipped: 'yes' }] });
    await expect(loadPastFights(CAMPAIGN)).rejects.toThrow();
  });
  it('is skipped by the id of the fight alone', async () => {
    const asked = answers({ success: true });
    await skipFightLoot(CAMPAIGN, FIGHT);
    expect(JSON.parse(String(asked.mock.calls[0]?.[1]?.body))).toEqual({ action: 'skipLoot', encounterId: FIGHT });
  });
  it('says apart from a distribution when it was skipped, so pages of the release before still offer it', () => {
    const body = { success: true, encounter: null, ended: null, paused: [], unbooked: [], pauses: [], events: [], dmIds: [], owners: {}, after: 0 };
    expect(parseLoaded({ ...body, loot: null, lootSkipped: at })).toMatchObject({ loot: null, lootSkipped: at });
    expect(parseLoaded({ ...body, loot: null })).toMatchObject({ loot: null });
  });
});
