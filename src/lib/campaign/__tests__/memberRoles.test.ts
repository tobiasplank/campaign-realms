// Who changes, removes and leaves (plan documentation/20261221_plan_next_stage/03_roles.md, sections 2 and 3)
import { describe, expect, it } from 'vitest';
import { assignableRoles, mayLeaveCampaign, mayRemoveMember, roleChangeEffect } from '../memberRoles';

const owner = { id: 'o', role: 'owner' as const };
const dm = { id: 'd', role: 'dm' as const };
const otherDm = { id: 'd2', role: 'dm' as const };
const player = { id: 'p', role: 'player' as const };
const guest = { id: 'g', role: 'guest' as const };

describe('assignableRoles', () => {
  it('lets the owner give every role to everyone else', () => {
    for (const target of [dm, player, guest]) expect(assignableRoles(owner, target)).toEqual(['dm', 'player', 'guest']);
  });

  it('never changes the owner or oneself', () => {
    expect(assignableRoles(dm, owner)).toEqual([]);
    expect(assignableRoles(owner, owner)).toEqual([]);
    expect(assignableRoles(dm, dm)).toEqual([]);
  });

  it('lets a DM manage players and guests, but appoint and remove no DMs', () => {
    expect(assignableRoles(dm, player)).toEqual(['player', 'guest']);
    expect(assignableRoles(dm, guest)).toEqual(['player', 'guest']);
    expect(assignableRoles(dm, otherDm)).toEqual([]);
  });

  it('gives players and guests nothing', () => {
    expect(assignableRoles(player, guest)).toEqual([]);
    expect(assignableRoles(guest, player)).toEqual([]);
  });
});

describe('removing and leaving', () => {
  it('follows the same rule as changing', () => {
    expect(mayRemoveMember(owner, dm)).toBe(true);
    expect(mayRemoveMember(dm, player)).toBe(true);
    expect(mayRemoveMember(dm, otherDm)).toBe(false);
    expect(mayRemoveMember(dm, owner)).toBe(false);
    expect(mayRemoveMember(player, guest)).toBe(false);
    expect(mayRemoveMember(player, player)).toBe(false);
  });

  it('lets the owner leave only with a silver crown', () => {
    expect(mayLeaveCampaign('owner', false)).toBe(false);
    expect(mayLeaveCampaign('owner', true)).toBe(true);
    expect(mayLeaveCampaign('dm', false)).toBe(true);
    expect(mayLeaveCampaign('guest', false)).toBe(true);
  });
});

describe('roleChangeEffect', () => {
  it('says what a change means', () => {
    expect(roleChangeEffect('guest', 'dm')).toBe('gains-dm');
    expect(roleChangeEffect('dm', 'player')).toBe('loses-dm');
    expect(roleChangeEffect('dm', 'guest')).toBe('loses-dm');
    expect(roleChangeEffect('player', 'guest')).toBe('becomes-guest');
    expect(roleChangeEffect('guest', 'player')).toBe('becomes-player');
  });
});
