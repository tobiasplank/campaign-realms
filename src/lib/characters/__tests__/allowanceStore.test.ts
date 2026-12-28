/** Allowing a point again when what was stored can't be read */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import type { Identity } from '../../crypto/identity';

const calls: string[] = [];
const state: { opened: unknown } = { opened: null };

vi.mock('../../campaignContent/client', async (original) => ({
  ...(await original<typeof import('../../campaignContent/client')>()),
  fetchCampaignContent: vi.fn(async () => [{ id: 'character' }]),
  openCampaignContent: vi.fn(async () => state.opened),
  deleteCampaignContent: vi.fn(async () => void calls.push('delete')),
  saveCampaignContent: vi.fn(async (_kinds: unknown, input: { id?: string; payload: { points: unknown[] } }) => void calls.push(`save ${input.id ?? 'on top'} ${input.payload.points.length}`)),
}));
vi.mock('../../campaignContent/unlocks', () => ({ fetchUnlockRecipients: vi.fn(async () => ({ publicKeys: [] })) }));
vi.mock('../../crypto/keyTrust', () => ({ keyTrust: () => ({ screen: () => ({ trusted: [] }) }) }));

const { changeAllowance, loadAllowances } = await import('../allowanceStore');

const point = { key: 'backgroundBonus', print: 'now' };
const change = () => changeAllowance('campaign', { id: 'character', ownerId: 'owner', ownerIsDm: true }, [{ point, on: true }], {} as CampaignKeys, { userId: 'dm' } as Identity);

describe('allowing a point', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('builds on what is stored', async () => {
    state.opened = { ok: true, handle: {}, value: { payload: { v: 1, points: [{ key: 'other', print: 'x' }] } } };
    expect(await change()).toHaveLength(2);
    expect(calls).toEqual(['save on top 2']);
  });

  it('starts anew where the stored row is damaged', async () => {
    state.opened = { ok: false, reason: 'damaged' };
    expect(await change()).toEqual([point]);
    expect(calls).toEqual(['delete', 'save character 1']);
  });

  it('never replaces what another DM role can still read', async () => {
    state.opened = { ok: false, reason: 'no-key' };
    await expect(change()).rejects.toMatchObject({ code: 'locked' });
    expect(calls).toEqual([]);
  });
});

describe('reading what is allowed', () => {
  const read = async () => (await loadAllowances('campaign', {} as CampaignKeys, { userId: 'dm' } as Identity))('character');

  it('tells a damaged row from one whose key is missing', async () => {
    state.opened = { ok: false, reason: 'damaged' };
    expect(await read()).toBe('damaged');
    state.opened = { ok: false, reason: 'no-key' };
    expect(await read()).toBe('locked');
  });
});
