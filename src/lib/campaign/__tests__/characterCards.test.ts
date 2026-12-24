import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dropAllShared } from '../../api/shared';
import type { CampaignCharacterRecord } from '../../characters/wire';
import type { Identity } from '../../crypto/identity';
import { characterNames } from '../characterCards';

const mocks = vi.hoisted(() => ({ fetchCampaignRecords: vi.fn() }));
vi.mock('../../characters/client', () => ({ fetchCampaignRecords: mocks.fetchCampaignRecords }));
vi.mock('../keys', () => ({
  ensureCampaignKeys: () => Promise.resolve({ keys: { campaign: { key: new Uint8Array(32), version: 2 } }, dmKeypair: null, state: { versions: { campaign: 2, dm: 2 } } }),
}));
// A card opens when its wrap fits the campaign key held now, and is not broken
vi.mock('../../characters/sharing', () => ({
  openGrantedSection: (id: string, _section: string, stored: { grants: { campaignKeyVersion: number; wrappedKey: string }[] } | undefined) =>
    Promise.resolve(
      stored?.grants.some((grant) => grant.campaignKeyVersion === 2 && grant.wrappedKey !== 'broken')
        ? { ok: true, value: { name: `Name ${id}`, level: 1, classLabel: 'Fighter' } }
        : { ok: false, reason: 'locked' },
    ),
}));

const identity = { userId: 'user' } as Identity;
const record = (id: string, version: number, wrappedKey = 'wrap', recipientKind = 'campaign'): CampaignCharacterRecord =>
  ({ id, owner: { signingKeys: null }, sections: { card: { envelope: {}, grants: [{ recipientKind, campaignKeyVersion: version, wrappedKey }] } } }) as unknown as CampaignCharacterRecord;

describe('character cards after a key change', () => {
  beforeEach(() => {
    dropAllShared();
    mocks.fetchCampaignRecords.mockReset();
  });

  it('loads cards wrapped for older keys once more, for all callers together', async () => {
    mocks.fetchCampaignRecords.mockResolvedValue([record('a', 2), record('b', 2), record('new', 2)]);
    const [first, second] = await Promise.all([characterNames('c', [record('a', 1), record('b', 2)], identity), characterNames('c', [record('a', 1)], identity)]);
    expect([...first].sort()).toEqual([['a', 'Name a'], ['b', 'Name b']]);
    expect([...second]).toEqual([['a', 'Name a']]);
    expect(mocks.fetchCampaignRecords).toHaveBeenCalledTimes(1);
  });

  it('asks for nothing when the wraps are current, broken, missing or not for this member', async () => {
    const none = { ...record('none', 1), sections: {} };
    const names = await characterNames('c', [record('a', 2), record('b', 2, 'broken'), record('gm', 1, 'wrap', 'campaign_gm'), none], identity);
    expect([...names.keys()]).toEqual(['a']);
    expect(mocks.fetchCampaignRecords).not.toHaveBeenCalled();
  });

  it('keeps the names it could open when the second load fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.fetchCampaignRecords.mockRejectedValue(new Error('offline'));
    expect([...(await characterNames('c', [record('a', 1), record('b', 2)], identity)).keys()]).toEqual(['b']);
    expect(log).toHaveBeenCalledOnce();
    log.mockRestore();
  });
});
