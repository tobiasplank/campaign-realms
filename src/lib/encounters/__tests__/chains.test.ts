import { describe, expect, it } from 'vitest';
import { anyHumanoid, chainClues } from '../chains';

type Pursuer = Parameters<typeof chainClues>[0][number];
const foe = (more: Partial<Pursuer> = {}): Pursuer => ({ kind: 'monster', hidden: false, creatureType: null, image: null, ...more });
const srd = (slug: string) => ({ srd: `monster/${slug}/0198c3f0-1234-7abc-8def-0123456789ab.webp` });

describe('characters in chains', () => {
  it('knows humanoids from what every member sees', () => {
    expect(chainClues([foe({ kind: 'pc' })])).toBe(true);
    expect(chainClues([foe({ image: { art: 'monster-beast' } }), foe({ image: { art: 'monster-humanoid' } })])).toBe(true);
    expect(chainClues([foe({ hidden: true, creatureType: 'humanoid' })])).toBe(true);
    expect(chainClues([foe({ image: srd('guard') }), foe({ image: srd('guard') }), foe({ image: srd('wolf') })])).toEqual(['guard', 'wolf']);
  });

  it('takes an NPC for a humanoid unless players see something else', () => {
    const portrait = { portrait: {} } as unknown as Pursuer['image'];
    expect(chainClues([foe({ kind: 'npc' })])).toBe(true);
    expect(chainClues([foe({ kind: 'npc', image: portrait })])).toBe(true);
    expect(chainClues([foe({ kind: 'npc', image: { art: 'monster-undead' } })])).toEqual([]);
    expect(chainClues([foe({ kind: 'npc', image: srd('wolf') })])).toEqual(['wolf']);
    // Unknown to players: neither the kind of combatant nor its portrait counts
    expect(chainClues([foe({ kind: 'npc', hidden: true })])).toEqual([]);
    expect(chainClues([foe({ kind: 'npc', hidden: true, image: portrait })])).toEqual([]);
    expect(chainClues([foe({ kind: 'npc', hidden: true, creatureType: 'undead' })])).toEqual([]);
  });

  it('leaves everything else unknown', () => {
    expect(chainClues([foe(), foe({ image: { art: 'monster-beast' } })])).toEqual([]);
    // A DM role sees the picture of a hidden opponent, players don't
    expect(chainClues([foe({ hidden: true, image: srd('guard') }), foe({ hidden: true, image: { art: 'monster-humanoid' } })])).toEqual([]);
    expect(chainClues([foe({ hidden: true, creatureType: 'undead' })])).toEqual([]);
  });

  it('asks about SRD monsters and takes a failure as no', async () => {
    const typeOf = async (slug: string) => {
      if (slug === 'broken') throw new Error('offline');
      return slug === 'guard' ? 'humanoid' : 'beast';
    };
    expect(await anyHumanoid(['wolf', 'guard'], typeOf)).toBe(true);
    expect(await anyHumanoid(['wolf', 'broken'], typeOf)).toBe(false);
    expect(await anyHumanoid([], typeOf)).toBe(false);
  });
});
