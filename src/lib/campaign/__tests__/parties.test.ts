import { describe, expect, it } from 'vitest';
import { forgetParty, knownMemberships, membersOf, npcsForPlayer, outsideParties, partiesOf, type PartyMembership } from '../parties';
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

  it('shows whom the reader knows, and strangers only in the parties of own characters', () => {
    const stranger = [row('p1', 'n1'), row('p2', 'n1'), row('p3', 'n1')];
    const named = new Set(['c1', 'c2']);
    expect(knownMemberships([...rows, ...stranger], { named, own: new Set(['c1']) })).toEqual([...rows, stranger[0]]);
    expect(knownMemberships([...rows, ...stranger], { named, own: new Set() })).toEqual(rows);
  });

  it('lists for players only the NPCs they know or play, with their parties', () => {
    const npc = (id: string, patch: Partial<{ name: string; revealed: boolean; controllerId: string }> = {}) => ({ id, name: null, revealed: false, controllerId: null, ...patch });
    const known = [npc('named', { name: 'Ada' }), npc('revealed', { revealed: true }), npc('mine', { controllerId: 'me' })];
    const members = [row('p1', 'c1'), row('p1', 'named'), row('p1', 'revealed'), row('p2', 'mine')];
    const others = [npc('other'), npc('played', { controllerId: 'someone' })];
    expect(npcsForPlayer([...known, ...others], [...members, row('p1', 'other'), row('p3', 'played'), row('p1', 'not-listed')], { userId: 'me', characters: new Set(['c1']) })).toEqual({ npcs: known, memberships: members });
  });

  it('names everyone the parties of one cast do not hold, once', () => {
    const pc = { id: 'p1', cast: 'pc' as const };
    const npc = { id: 'p2', cast: 'npc' as const };
    const members = [row('p1', 'travels'), row('p1', 'both'), row('p2', 'both'), row('p2', 'home'), row('p2', 'asks', 'requested'), row('gone', 'lost')];
    const ids = ['travels', 'both', 'home', 'asks', 'lost', 'alone'];
    expect(outsideParties(ids, [pc, npc], members, 'npc')).toEqual({ loose: ['asks', 'lost', 'alone'], elsewhere: [{ id: 'travels', parties: [pc] }] });
    expect(outsideParties(ids, [pc, npc], members, 'pc')).toEqual({ loose: ['asks', 'lost', 'alone'], elsewhere: [{ id: 'home', parties: [npc] }] });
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
