import { describe, expect, it } from 'vitest';
import { forgetParty, membersOf, partiesOf, type PartyMembership } from '../parties';
import { emptyRulesetManifest } from '../../campaignContent/payload';

const row = (partyId: string, characterId: string, status: PartyMembership['status'] = 'active'): PartyMembership => ({ partyId, characterId, status, createdAt: '2026-12-04T00:00:00Z' });

describe('party memberships', () => {
  const rows = [row('p1', 'c1'), row('p2', 'c1', 'requested'), row('p1', 'c2')];

  it('lists a character\'s parties, optionally without open requests', () => {
    expect(partiesOf('c1', rows)).toEqual(['p1', 'p2']);
    expect(partiesOf('c1', rows, true)).toEqual(['p1']);
  });

  it('counts only accepted members of a party', () => {
    expect([...membersOf('p1', rows)].sort()).toEqual(['c1', 'c2']);
    expect(membersOf('p2', rows).size).toBe(0);
  });
});

describe('forgetParty', () => {
  it('removes a dissolved party from unlock scopes and keeps everything else', () => {
    const manifest = {
      ...emptyRulesetManifest(),
      characterOptions: {
        a: { scope: 'all' as const },
        b: { scope: { parties: ['p1', 'p2'], characters: ['c9'] }, requiresApproval: true },
      },
    };
    const next = forgetParty(manifest, 'p1');
    expect(next.characterOptions.a).toEqual({ scope: 'all' });
    expect(next.characterOptions.b).toEqual({ scope: { parties: ['p2'], characters: ['c9'] }, requiresApproval: true });
  });

  it('returns the same manifest when the party had no unlocks', () => {
    const manifest = emptyRulesetManifest();
    expect(forgetParty(manifest, 'p1')).toBe(manifest);
  });
});
