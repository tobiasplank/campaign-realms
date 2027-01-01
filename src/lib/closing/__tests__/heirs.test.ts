/** Who carries on the campaigns of a deleted account (plan 20261225_plan_account_deletion.md). */
import { describe, expect, it } from 'vitest';
import type { OwnCampaign } from '../client';
import { candidatesOf, heirChanges, missingKeys, outcomeOf, undoOf } from '../heirs';

const DM = { id: 'dm', name: 'Dana', role: 'dm', readsSecrets: true } as const;
const NEW_DM = { id: 'new', name: 'Nele', role: 'dm', readsSecrets: false } as const;
const PLAYER = { id: 'player', name: 'Piet', role: 'player', readsSecrets: false } as const;
const GUEST = { id: 'guest', name: 'Gil', role: 'guest', readsSecrets: false } as const;
const campaign = (others: OwnCampaign['others'], deputyId: string | null = null): OwnCampaign => ({ id: 'c', publicId: 'P', title: 'T', deputyId, picture: null, others });

describe('the heirs of a campaign', () => {
  it('offers DMs first and never guests', () => expect(candidatesOf(campaign([PLAYER, GUEST, DM])).map((member) => member.id)).toEqual(['dm', 'player']));

  it('says what happens without one', () => {
    expect(outcomeOf(campaign([]), {})).toEqual({ kind: 'alone' });
    expect(outcomeOf(campaign([GUEST]), {})).toEqual({ kind: 'nobody' });
    expect(outcomeOf(campaign([DM], 'dm'), { c: null })).toEqual({ kind: 'nobody' });
    // Somebody who left meanwhile inherits nothing
    expect(outcomeOf(campaign([PLAYER], 'gone'), {})).toEqual({ kind: 'nobody' });
  });

  it('knows who becomes a DM and who lacks the key', () => {
    expect(outcomeOf(campaign([DM], 'dm'), {})).toMatchObject({ kind: 'heir', becomesDm: false, missing: false });
    expect(outcomeOf(campaign([PLAYER]), { c: 'player' })).toMatchObject({ kind: 'heir', becomesDm: true, missing: false });
    expect(missingKeys([campaign([NEW_DM, DM])], { c: 'new' })).toEqual(['c']);
    expect(missingKeys([campaign([NEW_DM, DM])], { c: 'dm' })).toEqual([]);
  });

  it('changes only what was chosen anew', () => {
    expect(heirChanges([campaign([DM], 'dm')], {})).toEqual([]);
    expect(heirChanges([campaign([DM], 'dm')], { c: null })).toEqual([{ campaignId: 'c', heirId: null, becomesDm: false }]);
    expect(heirChanges([campaign([PLAYER])], { c: 'player' })).toEqual([{ campaignId: 'c', heirId: 'player', becomesDm: true }]);
    expect(heirChanges([campaign([])], { c: null })).toEqual([]);
  });

  it('remembers what a choice changed, for an account that stays', () => {
    const before = [campaign([DM, PLAYER], 'dm')];
    expect(heirChanges(before, { c: 'player' }).map((change) => undoOf(before, change))).toEqual([{ campaignId: 'c', deputyId: 'dm', playerId: 'player' }]);
    expect(heirChanges(before, { c: null }).map((change) => undoOf(before, change))).toEqual([{ campaignId: 'c', deputyId: 'dm', playerId: null }]);
  });
});
