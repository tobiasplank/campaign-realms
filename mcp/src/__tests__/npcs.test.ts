import { describe, expect, it } from 'vitest';
import type { NpcStatBlockSheet } from '../../../src/lib/npcs/statBlock';
import type { Candidate } from '../../../src/lib/npcs/statBlockSources';
import type { NpcRecord } from '../../../src/lib/npcs/wire';
import { findStatBlock, npcLine, npcStory, NPC_STORY_FIELDS, statBlockText } from '../tools/npcs';

const ID = '01a240e4-26d7-79b3-b850-bfdd13a7bc1d';
const MEMBER = '01a240ba-49b1-7b35-aa51-8d1cce39a2ff';

const candidate = (key: string, ...names: string[]): Candidate => ({ key, source: key.startsWith('srd:') ? 'srd' : 'creature', label: names[0], names, challengeRating: 1, load: async () => null });
const CANDIDATES = [candidate(`creature:${ID}`, 'Marsh Guard', 'Marschwache'), candidate(`commoner:${MEMBER}`, 'Wolf'), candidate('srd:bandit-captain', 'Bandit Captain', 'Banditenhauptmann'), candidate('srd:wolf', 'Wolf')];

describe('NPC tools (plan MCP server)', () => {
  it('takes the story without its secrets', () => {
    expect(NPC_STORY_FIELDS).not.toContain('secrets');
    expect(npcStory({ story: { ideals: 'Order' } }).fields).toMatchObject({ ideals: 'Order', backstory: '', secrets: '' });
    expect(npcStory({}).fields.secrets).toBe('');
    expect(() => npcStory({ story: { secrets: 'x' } })).toThrow(/plan_write/);
    expect(() => npcStory({ story: { hobby: 'x' } })).toThrow();
    expect(() => npcStory({ story: 'x' })).toThrow();
    expect(() => npcStory({ story: { ideals: 'x'.repeat(4001) } })).toThrow();
  });

  it('finds a stat block by key, id, slug or name', () => {
    expect(findStatBlock(CANDIDATES, ID).key).toBe(`creature:${ID}`);
    expect(findStatBlock(CANDIDATES, 'marschwache').key).toBe(`creature:${ID}`);
    expect(findStatBlock(CANDIDATES, 'bandit-captain').key).toBe('srd:bandit-captain');
    expect(findStatBlock(CANDIDATES, 'Bandit Captain').key).toBe('srd:bandit-captain');
    expect(findStatBlock(CANDIDATES, `commoner:${MEMBER}`).key).toBe(`commoner:${MEMBER}`);
  });

  it('writes nothing for an unknown stat block and asks when a name fits several', () => {
    expect(() => findStatBlock(CANDIDATES, 'Nobody')).toThrow(/Nothing was written/);
    const twins = [candidate(`creature:${ID}`, 'Night Hound'), candidate(`creature:${MEMBER}`, 'Night Hound')];
    expect(() => findStatBlock(twins, 'Night Hound')).toThrow(new RegExp(`creature:${ID}, creature:${MEMBER}`));
  });

  it('lists what the players know and who runs the NPC', () => {
    const record = (settings: Partial<NpcRecord['settings']>) => ({ id: ID, settings: { revealed: false, controllerId: null, canPlay: false, combat: 'none', ...settings } }) as NpcRecord;
    expect(npcLine({ record: record({}), name: 'Mara', role: 'Baker' }, MEMBER)).toBe(`- ${ID} "Mara" (Baker, hidden from the players, no combat values)`);
    expect(npcLine({ record: record({ revealed: true, controllerId: MEMBER, combat: 'statblock' }), name: null, role: '' }, MEMBER)).toBe(`- ${ID} (name not readable) (known to the players, stat block, assigned to this member)`);
  });

  it('sums a stat block up without its rules texts', () => {
    const ability = { save: 0, score: 10 };
    const sheet = {
      version: 1,
      kind: 'statblock',
      name: { en: 'Marsh Guard', de: 'Marschwache' },
      source: 'creature',
      statBlock: {
        typeLine: { en: 'Medium Humanoid, Neutral' },
        challengeRating: 0.5,
        armorClass: 14,
        hitPoints: { average: 11, formula: '2d8 + 2' },
        speedText: { en: '30 ft.' },
        abilities: { str: { save: 2, score: 14 }, dex: ability, con: ability, int: ability, wis: ability, cha: ability },
        sections: { actions: { entries: [{ name: { en: 'Pike' }, text: { en: 'A long rules text.' } }] } },
      },
    } as unknown as NpcStatBlockSheet;
    const text = statBlockText(sheet, 'de');
    expect(text).toContain('Marschwache');
    expect(text).toContain('Armor Class 14, Hit Points 11 (2d8 + 2)');
    expect(text).toContain('STR 14');
    expect(text).toContain('actions: Pike');
    expect(text).not.toContain('rules text');
  });
});
