// Campaign roles and platform admin gates (moved from scripts/verify-campaign-flow.mjs, audit WP-19)
import { describe, expect, it } from 'vitest';
import { canCreateCampaign, canCreateCharacter, canManageCampaign, hasCampaignPermission, isCampaignDm, isCampaignOwner, isPlatformAdmin } from '../rbac';

describe('campaign roles', () => {
  it('lets only owners and co-owners manage the campaign', () => {
    expect(['owner', 'co_owner', 'dm', 'player', 'guest'].map((role) => canManageCampaign(role as never))).toEqual([true, true, false, false, false]);
  });

  it('gives DM powers to owners, co-owners and DMs', () => {
    expect(['owner', 'co_owner', 'dm', 'player'].map((role) => isCampaignDm(role as never))).toEqual([true, true, true, false]);
  });

  it('keeps module management with owners and co-owners, party chat with players', () => {
    expect(hasCampaignPermission('owner', 'manage_modules')).toBe(true);
    expect(hasCampaignPermission('co_owner', 'manage_modules')).toBe(true);
    expect(hasCampaignPermission('dm', 'manage_modules')).toBe(false);
    expect(hasCampaignPermission('player', 'party_chat')).toBe(true);
  });

  it('lets only the owner delete the campaign', () => {
    expect(['owner', 'co_owner', 'dm', 'player'].map((role) => isCampaignOwner(role as never))).toEqual([true, false, false, false]);
  });

  it('keeps platform admins out of playing', () => {
    expect(isPlatformAdmin({ isAdmin: true })).toBe(true);
    expect(isPlatformAdmin({ isAdmin: false })).toBe(false);
    expect(canCreateCampaign({ isAdmin: true })).toBe(false);
    expect(canCreateCampaign({ isAdmin: false })).toBe(true);
    expect(canCreateCharacter({ isAdmin: true })).toBe(false);
    expect(canCreateCharacter({ isAdmin: false })).toBe(true);
  });
});
