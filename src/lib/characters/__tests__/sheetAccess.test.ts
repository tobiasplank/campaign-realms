import { describe, expect, it } from 'vitest';
import type { CampaignKeys } from '../../campaign/keys';
import { closedSheet } from '../sheetAccess';
import type { GrantedSection } from '../wire';

const held = (campaign: number | null, change: Partial<CampaignKeys> = {}) =>
  ({
    keys: campaign === null ? {} : { campaign: { key: new Uint8Array(), version: campaign } },
    dmKeypair: null,
    state: { versions: { campaign: 2, dm: 1 } } as CampaignKeys['state'],
    waiting: campaign === null ? ['campaign'] : [],
    lost: [],
    broken: [],
    ...change,
  }) satisfies Parameters<typeof closedSheet>[2];
const sheet = (...grants: ['campaign' | 'campaign_gm', number][]) =>
  ({ envelope: {} as GrantedSection['envelope'], grants: grants.map(([recipientKind, campaignKeyVersion]) => ({ recipientKind, campaignKeyVersion, wrappedKey: '' })) }) satisfies GrantedSection;

describe('why a sheet is not open', () => {
  it('waits for a key that is on its way', () => {
    expect(closedSheet('locked', sheet(['campaign', 2]), held(null), true)).toBe('key');
    expect(closedSheet('locked', sheet(['campaign', 2]), held(1), false)).toBe('key');
    expect(closedSheet('locked', sheet(['campaign_gm', 1]), held(2, { waiting: ['dm'] }), true)).toBe('key');
  });

  it('asks the server again before it calls a sheet closed', () => {
    for (const reason of ['missing', 'damaged', 'locked'] as const) {
      expect(closedSheet(reason, undefined, held(2), false)).toBe('unsure');
      expect(closedSheet(reason, undefined, held(2), true)).toBe('denied');
    }
  });

  it('is closed for players when only DM roles hold it, and when nobody has the key', () => {
    expect(closedSheet('locked', sheet(['campaign_gm', 1]), held(2), true)).toBe('denied');
    expect(closedSheet('locked', sheet(['campaign', 2]), held(null, { lost: ['campaign'] }), true)).toBe('denied');
    expect(closedSheet('locked', sheet(['campaign', 2]), held(2), true)).toBe('denied');
  });
});
