import { describe, expect, it } from 'vitest';
import type { PartyMembership } from '../parties';
import { partyRoles, roleActions } from '../partyRoles';
import type { Roster } from '../roster';

const PARTY = 'party';
const member = (characterId: string, status: PartyMembership['status'] = 'active'): PartyMembership => ({ partyId: PARTY, characterId, status, createdAt: '2026-12-23T12:00:00Z' });
const roster = (leader: string | null, deputy: string | null = null, inactive: string[] = []): Roster => ({
  settings: [{ partyId: PARTY, inactiveSince: null, leaderCharacterId: leader, leaderSource: leader ? 'dm' : null, leaderSince: null, deputyCharacterId: deputy }],
  votes: [],
  inactiveCharacters: inactive,
});
const ask = (characterId: string, options: { roster?: Roster; isDm?: boolean; own?: string[] }) =>
  partyRoles({
    partyId: PARTY,
    characterId,
    memberships: [member('a'), member('b'), member('npc'), member('waiting', 'requested')],
    roster: options.roster ?? roster(null),
    npcs: new Set(['npc']),
    isDm: options.isDm ?? false,
    own: new Set(options.own ?? []),
  });

describe('role in a party', () => {
  it('lets DM roles choose freely, NPCs lead but are no deputies', () => {
    expect(ask('a', { isDm: true })).toEqual({ partyId: PARTY, current: 'none', choices: ['leader', 'deputy', 'none'] });
    expect(ask('npc', { isDm: true })?.choices).toEqual(['leader', 'none']);
    expect(ask('a', { isDm: true, roster: roster('a') })?.current).toBe('leader');
  });

  it('offers nothing for requests and inactive characters', () => {
    expect(ask('waiting', { isDm: true })).toBeNull();
    expect(ask('a', { isDm: true, roster: roster(null, null, ['a']) })).toBeNull();
    // An inactive leader can still be relieved
    expect(ask('a', { isDm: true, roster: roster('a', null, ['a']) })?.choices).toEqual(['leader', 'none']);
  });

  it('lets the player of the leader appoint only the deputy', () => {
    expect(ask('b', { roster: roster('a'), own: ['a'] })?.choices).toEqual(['deputy', 'none']);
    expect(ask('a', { roster: roster('a'), own: ['a'] })).toBeNull();
    expect(ask('b', { roster: roster('a'), own: ['b'] })).toBeNull();
  });

  it('ends the role before and names the new one', () => {
    const party = (current: 'leader' | 'deputy' | 'none') => ({ partyId: PARTY, current });
    expect(roleActions('a', party('none'), 'leader')).toEqual([{ action: 'appoint', partyId: PARTY, characterId: 'a' }]);
    expect(roleActions('a', party('deputy'), 'leader')).toEqual([{ action: 'deputy', partyId: PARTY, characterId: null }, { action: 'appoint', partyId: PARTY, characterId: 'a' }]);
    expect(roleActions('a', party('leader'), 'none')).toEqual([{ action: 'appoint', partyId: PARTY, characterId: null }]);
    expect(roleActions('a', party('leader'), 'leader')).toEqual([]);
  });
});
