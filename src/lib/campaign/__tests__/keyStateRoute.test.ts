/**
 * GET /api/campaigns/<id>/keys: a failed read is an error, never "you have no
 * key" (plan documentation/20261225_plan_last_campaign_key.md).
 */
import type { APIContext } from 'astro';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '../../../pages/api/campaigns/[id]/keys';

const CAMPAIGN = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const answers = vi.hoisted(() => ({ failing: '' }));

vi.mock('../../supabase', () => {
  const rows: Record<string, unknown> = {
    campaigns: { id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b', campaign_key_version: 1, dm_key_version: 1, campaign_key_check: '\\x00', dm_key_check: '\\x00', dm_public_key_x25519: null, dm_public_key_mlkem: null, campaign_key_rotation_required: false, dm_key_rotation_required: false },
    campaign_members: { role: 'dm' },
    campaign_keys: [{ key_kind: 'campaign', key_version: 1, wrapped_key: '\\x0102' }],
  };
  const answer = (name: string) => (answers.failing === name ? { data: null, error: { code: '57014' } } : { data: rows[name] ?? [], error: null });
  const query = (name: string) => {
    const chain = { select: () => chain, eq: () => chain, in: () => chain, is: () => Promise.resolve(answer(name)), maybeSingle: () => Promise.resolve(answer(name)) };
    return chain;
  };
  return { createSupabaseServerClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'member' } } }) }, from: query, rpc: async (name: string) => answer(name) }) };
});

async function read(failing = '') {
  answers.failing = failing;
  const url = new URL(`https://realm.example/api/campaigns/${CAMPAIGN}/keys`);
  const response = await GET({ locals: { locale: 'en' }, params: { id: CAMPAIGN }, url } as unknown as APIContext);
  return { status: response.status, body: await response.json() };
}

afterEach(() => vi.restoreAllMocks());

describe('the key state of a member', () => {
  it('holds their own copy', async () => {
    const { status, body } = await read();
    expect([status, body.state.own]).toEqual([200, { campaign: 'AQI=', dm: null }]);
  });

  it.each(['campaign_keys', 'campaigns', 'campaign_members'])('is an error when %s can’t be read', async (table) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { status, body } = await read(table);
    expect([status, body.success, 'state' in body]).toEqual([500, false, false]);
    expect(log.mock.calls.flat()).toContain('57014');
  });

  it('comes without the other holders when only they can’t be read', async () => {
    expect((await read()).body.heldByOthers).toEqual([]);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { status, body } = await read('campaign_keys_held_by_others');
    expect([status, body.state.own.campaign, 'heldByOthers' in body]).toEqual([200, 'AQI=', false]);
    expect(log.mock.calls.flat()).toContain('57014');
  });
});
