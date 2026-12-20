import { describe, expect, it } from 'vitest';
import { assignableRoles, roleChangeEffect } from '../memberRoles';

const owner = { id: 'o', role: 'owner' as const };
const coOwner = { id: 'c', role: 'co_owner' as const };
const dm = { id: 'd', role: 'dm' as const };
const player = { id: 'p', role: 'player' as const };
const guest = { id: 'g', role: 'guest' as const };

describe('assignableRoles', () => {
  it('lets the owner give every role but owner to everyone else', () => {
    expect(assignableRoles(owner, player)).toEqual(['co_owner', 'dm', 'player', 'guest']);
    expect(assignableRoles(owner, coOwner)).toEqual(['co_owner', 'dm', 'player', 'guest']);
  });

  it('never changes the owner or the actor', () => {
    expect(assignableRoles(coOwner, owner)).toEqual([]);
    expect(assignableRoles(owner, owner)).toEqual([]);
    expect(assignableRoles(coOwner, coOwner)).toEqual([]);
  });

  it('lets co-owners assign DM, player and guest, but not touch other co-owners', () => {
    expect(assignableRoles(coOwner, guest)).toEqual(['dm', 'player', 'guest']);
    expect(assignableRoles(coOwner, { id: 'c2', role: 'co_owner' })).toEqual([]);
  });

  it('gives DMs, players and guests no say', () => {
    expect(assignableRoles(dm, player)).toEqual([]);
    expect(assignableRoles(player, guest)).toEqual([]);
    expect(assignableRoles(guest, player)).toEqual([]);
  });
});

describe('roleChangeEffect', () => {
  it('names the key consequences', () => {
    expect(roleChangeEffect('player', 'dm')).toBe('gains-dm');
    expect(roleChangeEffect('guest', 'co_owner')).toBe('gains-dm');
    expect(roleChangeEffect('dm', 'player')).toBe('loses-dm');
    expect(roleChangeEffect('co_owner', 'guest')).toBe('loses-dm');
    expect(roleChangeEffect('player', 'guest')).toBe('becomes-guest');
    expect(roleChangeEffect('guest', 'player')).toBe('becomes-player');
    expect(roleChangeEffect('co_owner', 'dm')).toBe('stays-dm');
  });
});
