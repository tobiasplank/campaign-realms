import { describe, expect, it } from 'vitest';
import type { CampaignLibrary } from '../../campaignContent/library';
import type { MonsterIndexEntry } from '../../companions/creatures';
import type { MonsterData } from '../../srd/schema';
import { copiedStatBlock, srdCandidates, type Candidate } from '../statBlockSources';

describe('stat blocks an NPC can copy', () => {
  it('leaves out SRD monsters the campaign disabled', () => {
    const index = ['wolf', 'goblin-warrior'].map((slug) => ({ slug, name: { en: slug }, challengeRating: 0.25 })) as unknown as MonsterIndexEntry[];
    const library = { ruleset: { manifest: { excluded: ['srd:monster:wolf'] } } } as unknown as CampaignLibrary;
    expect(srdCandidates(index, library, 'en').map((entry) => entry.key)).toEqual(['srd:goblin-warrior']);
  });

  it('copies the block and names its creature apart from the sheet', async () => {
    const data = { armorClass: 13 } as MonsterData;
    const candidate: Candidate = { key: 'srd:wolf', source: 'srd', label: 'Wolf', names: ['Wolf'], challengeRating: 0.25, picture: { creatureType: 'beast' }, load: async () => ({ name: { en: 'Wolf' }, data, origin: { ref: 'srd:wolf' } }) };
    expect(await copiedStatBlock(candidate, 'id')).toEqual({ sheet: { version: 1, kind: 'statblock', name: { en: 'Wolf' }, statBlock: data, source: 'srd', assigned: 'id' }, base: { assigned: 'id', ref: 'srd:wolf' } });
    expect(await copiedStatBlock({ ...candidate, load: async () => null }, 'id')).toBeNull();
  });
});
