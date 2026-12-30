import { describe, expect, it } from 'vitest';
import { leadsParty } from '../ledParties';

const row = (leader: Parameters<typeof leadsParty>[0]['leader']) => ({ party_id: 'p', leader });

describe('leadsParty', () => {
  it('is the player of the leader, for an NPC whoever controls it', () => {
    expect(leadsParty(row({ owner_id: 'a', kind: 'pc', npc: null }), 'a')).toBe(true);
    expect(leadsParty(row({ owner_id: 'a', kind: 'pc', npc: null }), 'b')).toBe(false);
    expect(leadsParty(row({ owner_id: 'a', kind: 'npc', npc: { controller_id: 'b' } }), 'b')).toBe(true);
    expect(leadsParty(row({ owner_id: 'a', kind: 'npc', npc: [{ controller_id: 'b' }] }), 'a')).toBe(false);
    expect(leadsParty(row({ owner_id: 'a', kind: 'npc', npc: { controller_id: null } }), 'a')).toBe(true);
    expect(leadsParty(row(null), 'a')).toBe(false);
  });
});
