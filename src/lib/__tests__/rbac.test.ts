// Campaign rights and platform admin gates (plan documentation/20261221_plan_next_stage/03_roles.md, phase 1)
import { describe, expect, it } from 'vitest';
import { campaignRoleOf, TRANSFER_TARGET_ROLES } from '../campaign/roles';
import { CAMPAIGN_RIGHTS, canBringCharacters, canCreateCampaign, canCreateCharacter, canManageCampaign, DM_ROLES, hasCampaignRight, isCampaignDm, isPlatformAdmin, type CampaignRight } from '../rbac';

const ROLES = ['owner', 'co_owner', 'dm', 'player', 'guest'] as const;

/** Every cell of the table: owner, co-owner, DM, leader of the party (a player), player, guest */
const TABLE: Record<CampaignRight, [boolean, boolean, boolean, boolean, boolean, boolean]> = {
  delete_campaign: [true, false, false, false, false, false],
  transfer_ownership: [true, false, false, false, false, false],
  assign_co_owner: [true, false, false, false, false, false],
  appoint_dms: [true, true, false, false, false, false],
  manage_settings: [true, true, false, false, false, false],
  manage_members: [true, true, false, false, false, false],
  run_campaign: [true, true, true, false, false, false],
  hand_out_storage: [true, true, true, true, false, false],
  act_for_party: [true, true, true, true, false, false],
  play: [true, true, true, true, true, false],
  read_campaign: [true, true, true, true, true, true],
};

describe('campaign rights', () => {
  it.each(Object.entries(TABLE))('%s', (right, expected) => {
    const name = right as CampaignRight;
    expect([
      hasCampaignRight('owner', name),
      hasCampaignRight('co_owner', name),
      hasCampaignRight('dm', name),
      hasCampaignRight('player', name, { leadsParty: true }),
      hasCampaignRight('player', name),
      hasCampaignRight('guest', name),
    ]).toEqual(expected);
  });

  it('checks every right there is', () => {
    expect(Object.keys(TABLE).sort()).toEqual(Object.keys(CAMPAIGN_RIGHTS).sort());
  });

  it('gives the owner every right through the owner tag, whatever the role column says', () => {
    for (const right of Object.keys(TABLE) as CampaignRight[]) {
      expect(hasCampaignRight('dm', right, { isOwner: true })).toBe(true);
      expect(hasCampaignRight(null, right, { isOwner: true })).toBe(true);
      expect(hasCampaignRight('dm', right, { isOwner: false })).toBe(hasCampaignRight('dm', right));
    }
  });

  it('gives nothing to someone without a role', () => {
    for (const right of Object.keys(TABLE) as CampaignRight[]) {
      expect(hasCampaignRight(null, right)).toBe(false);
      expect(hasCampaignRight(undefined, right)).toBe(false);
    }
  });

  it('keeps the short questions in line with the table', () => {
    expect(ROLES.map(canManageCampaign)).toEqual([true, true, false, false, false]);
    expect(ROLES.map(isCampaignDm)).toEqual([true, true, true, false, false]);
    expect(ROLES.map(canBringCharacters)).toEqual([true, true, true, true, false]);
    expect(DM_ROLES).toEqual(['owner', 'co_owner', 'dm']);
    expect(TRANSFER_TARGET_ROLES).toEqual(['co_owner', 'dm']);
  });
});

describe('campaignRoleOf', () => {
  it('reads the owner from the campaign and every other role from the member row', () => {
    expect(campaignRoleOf('a', 'a', 'dm')).toBe('owner');
    expect(campaignRoleOf('a', 'a', undefined)).toBe('owner');
    expect(campaignRoleOf('a', 'b', 'player')).toBe('player');
    expect(campaignRoleOf('a', 'b', undefined)).toBeNull();
    expect(campaignRoleOf('a', 'b', 'king')).toBeNull();
  });
});

describe('platform admins', () => {
  it('stay out of playing', () => {
    expect(isPlatformAdmin({ isAdmin: true })).toBe(true);
    expect(isPlatformAdmin({ isAdmin: false })).toBe(false);
    expect(canCreateCampaign({ isAdmin: true })).toBe(false);
    expect(canCreateCampaign({ isAdmin: false })).toBe(true);
    expect(canCreateCharacter({ isAdmin: true })).toBe(false);
    expect(canCreateCharacter({ isAdmin: false })).toBe(true);
  });
});
