import { describe, expect, it } from 'vitest';
import { eligibleOf, tallyParty, voteOf, type Roster } from '../roster';
import type { PartyMembership } from '../parties';

const member = (characterId: string, status: 'active' | 'requested' = 'active', partyId = 'p'): PartyMembership => ({
  partyId,
  characterId,
  status,
  createdAt: '2026-12-11T10:00:00.000Z',
});

const roster = (overrides: Partial<Roster> = {}): Roster => ({ settings: [], votes: [], inactiveCharacters: [], ...overrides });
const vote = (voter: string, choice: string | null, partyId = 'p') => ({ partyId, voterCharacterId: voter, choiceCharacterId: choice });

describe('eligibleOf', () => {
  it('counts accepted, active characters of the party only', () => {
    const memberships = [member('a'), member('b'), member('c', 'requested'), member('d', 'active', 'other'), member('e')];
    expect(eligibleOf('p', memberships, roster({ inactiveCharacters: ['e'] }))).toEqual(['a', 'b']);
  });
});

describe('NPC members', () => {
  it('neither vote nor count as eligible', () => {
    const memberships = ['a', 'b', 'n'].map((id) => member(id));
    const npcs = new Set(['n']);
    expect(eligibleOf('p', memberships, roster(), npcs)).toEqual(['a', 'b']);
    const tally = tallyParty('p', memberships, roster({ votes: [vote('n', 'a'), vote('a', 'n')] }), npcs);
    expect(tally.eligible).toBe(2);
    expect(tally.counts.size).toBe(0);
  });
});

describe('tallyParty', () => {
  const memberships = [member('a'), member('b'), member('c'), member('d')];

  it('needs more than half of all eligible characters', () => {
    expect(tallyParty('p', memberships, roster()).needed).toBe(3);
    expect(tallyParty('p', memberships.slice(0, 3), roster()).needed).toBe(2);
    expect(tallyParty('p', memberships.slice(0, 1), roster()).needed).toBe(1);
  });

  it('counts votes per candidate and for "no leader"', () => {
    const tally = tallyParty('p', memberships, roster({ votes: [vote('a', 'b'), vote('b', 'b'), vote('c', null)] }));
    expect(tally.counts.get('b')).toBe(2);
    expect(tally.counts.get('')).toBe(1);
  });

  it('ignores votes of and for characters that may not vote', () => {
    const tally = tallyParty(
      'p',
      [...memberships, member('x', 'requested')],
      roster({ inactiveCharacters: ['d'], votes: [vote('d', 'a'), vote('a', 'x'), vote('b', 'a')] }),
    );
    expect(tally.eligible).toBe(3);
    expect(tally.counts.get('a')).toBe(1);
    expect(tally.counts.has('x')).toBe(false);
  });

  it('counts votes against the current leader', () => {
    const settings = [{ partyId: 'p', inactiveSince: null, leaderCharacterId: 'a', leaderSource: 'dm' as const, leaderSince: '2026-12-11T10:00:00.000Z' }];
    const tally = tallyParty('p', memberships, roster({ settings, votes: [vote('a', 'a'), vote('b', null), vote('c', 'd')] }));
    expect(tally.against).toBe(2);
  });
});

describe('voteOf', () => {
  it('tells a missing vote from a vote for "no leader"', () => {
    const state = roster({ votes: [vote('a', null)] });
    expect(voteOf(state, 'p', 'a')).toBeNull();
    expect(voteOf(state, 'p', 'b')).toBeUndefined();
  });
});
