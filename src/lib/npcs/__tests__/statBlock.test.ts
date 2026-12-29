import { describe, expect, it } from 'vitest';
import type { MonsterData } from '../../srd/schema';
import { damageCompanion } from '../../play/companions';
import { emptyPlayState, parsePlayState } from '../../play/state';
import { parseSectionValue } from '../../characters/client';
import {
  emptyStatBlockPlay,
  entryAttack,
  entryLimit,
  limitedEntries,
  setUsed,
  legendaryLimits,
  limitIn,
  npcStatBlockSheet,
  parseNpcStatBlockPlay,
  parseNpcStatBlockSheet,
  restStatBlock,
  setInLair,
  spendLegendary,
  startTurn,
  withCompanion,
} from '../statBlock';

const goblin: MonsterData = {
  xp: 50,
  sizes: ['small'],
  speed: { walk: 30 },
  details: { languages: { en: 'Common, Goblin' } },
  sections: {
    actions: {
      entries: [
        {
          name: { en: 'Scimitar', de: 'Krummsäbel' },
          text: { en: '*Melee Attack Roll:* +4, reach 5 ft. *Hit:* 5 (1d6 + 2) Slashing damage.', de: '*Nahkampfangriffswurf:* +4, Reichweite 1,5 m. *Treffer:* 5 (1W6+2) Hiebschaden.' },
        },
      ],
    },
  },
  typeLine: { en: 'Small Fey (Goblinoid), Chaotic Neutral' },
  abilities: {
    str: { save: -1, score: 8 },
    dex: { save: 2, score: 15 },
    con: { save: 0, score: 10 },
    int: { save: 0, score: 10 },
    wis: { save: -1, score: 8 },
    cha: { save: -1, score: 8 },
  },
  alignment: 'chaotic-neutral',
  hitPoints: { average: 10, formula: '3d6' },
  speedText: { en: '30 ft.' },
  armorClass: 15,
  initiative: 2,
  creatureType: 'fey',
  challengeRating: 0.25,
  proficiencyBonus: 2,
  passivePerception: 9,
} as MonsterData;

const legendary: MonsterData = {
  ...goblin,
  sections: {
    ...goblin.sections,
    traits: { entries: [{ name: { en: 'Legendary Resistance (3/Day, or 4/Day in Lair)', de: 'Legendäre Resistenz (3-mal täglich, im Hort 4-mal täglich)' }, text: { en: 'If it fails a saving throw, it can succeed instead.' } }] },
    legendaryActions: {
      intro: { en: '*Legendary Action Uses: 3 (4 in Lair). Immediately after another creature’s turn, it can expend a use.*' },
      entries: [{ name: { en: 'Slash' }, text: { en: 'It makes one Scimitar attack.' } }],
    },
  },
};

describe('NPC stat block sheet', () => {
  it('round-trips and rejects other shapes', () => {
    const sheet = npcStatBlockSheet({ en: 'Goblin Warrior' }, goblin, 'srd');
    expect(parseNpcStatBlockSheet(JSON.parse(JSON.stringify(sheet)))).toEqual(sheet);
    expect(parseNpcStatBlockSheet({ ...sheet, kind: 'build' })).toBeNull();
    expect(parseNpcStatBlockSheet({ ...sheet, source: 'web' })).toBeNull();
    expect(parseNpcStatBlockSheet({ ...sheet, extra: 1 })).toBeNull();
    expect(parseNpcStatBlockSheet({ ...sheet, statBlock: { ...goblin, armorClass: 'high' } })).toBeNull();
  });
});

describe('what an NPC was made from', () => {
  const sheet = npcStatBlockSheet({ en: 'Goblin Warrior' }, goblin, 'srd');
  const read = (base: unknown) => parseNpcStatBlockSheet({ ...sheet, base });

  it('reads the creature, with or without a fingerprint', () => {
    for (const base of [{ ref: 'srd:goblin-warrior', print: 'ab'.repeat(32) }, { ref: 'campaign:00000000-0000-7000-8000-000000000001' }, { ref: 'commoner' }]) expect(read(base)?.base).toEqual(base);
  });

  it('rejects names and anything else', () => {
    for (const base of [null, 'srd:wolf', {}, { ref: 'Goblin Warrior' }, { ref: 'srd:Wolf' }, { ref: 'campaign:1' }, { ref: `srd:${'a'.repeat(200)}` }, { ref: 'srd:wolf', print: 'ab' }, { ref: 'srd:wolf', name: 'Wolf' }]) expect(read(base)).toBeNull();
  });

  it('links attacks with items', () => {
    const linked = (link: object) => {
      const [entry] = goblin.sections.actions!.entries;
      return parseNpcStatBlockSheet({ ...sheet, statBlock: { ...goblin, sections: { actions: { entries: [{ ...entry, ...link }] } } } });
    };
    expect(linked({ item: 'scimitar' })?.statBlock.sections.actions?.entries[0].item).toBe('scimitar');
    expect(linked({ crumbles: true })?.statBlock.sections.actions?.entries[0].crumbles).toBe(true);
    for (const link of [{ item: 'Krummsäbel' }, { item: 3 }, { crumbles: false }, { crumbles: true, item: 'scimitar' }]) expect(linked(link)).toBeNull();
  });
});

describe('what an NPC wears and carries', () => {
  const worn = { ...emptyStatBlockPlay(), attuned: ['srd:item:cloak-of-protection'], wear: { 'srd:item:scimitar|worn': 2 }, liquids: { 'srd:item:waterskin': 2 }, doses: { 'srd:item:restorative-ointment': 3 }, used: { 'item:srd:item:staff-of-power': 30 } };

  it('stays through damage, notes, turns and rests', () => {
    const read = parseNpcStatBlockPlay(JSON.parse(JSON.stringify(worn)));
    expect(read).toEqual(worn);
    const { used: _used, ...carried } = worn;
    expect(withCompanion(read!, (companion) => damageCompanion(companion, 10, 4))).toEqual({ ...worn, damage: 4 });
    expect(setInLair(startTurn(read!), true)).toEqual({ ...worn, inLair: true });
    expect(restStatBlock(read!)).toEqual(carried);
  });

  it('is read as strictly as for a character', () => {
    for (const change of [{ attuned: [] }, { wear: { scimitar: 0 } }, { equipped: { head: 1 } }, { packs: 3 }, { liquids: { 'srd:item:waterskin': -1 } }, { stowedFuel: { 'srd:item:lamp': 30 } }, { doses: { 'srd:item:restorative-ointment': 99 } }, { sustenance: { food: 1, water: 1 } }, { used: { 'actions:howl': 30 } }]) {
      expect(parseNpcStatBlockPlay({ ...worn, ...change })).toBeNull();
    }
  });
});

describe('NPC stat block play state', () => {
  it('parses strictly and stays minimal', () => {
    const play = emptyStatBlockPlay();
    expect(parseNpcStatBlockPlay(play)).toEqual(play);
    expect(parseNpcStatBlockPlay({ ...play, legendaryActions: 2, inLair: true })).toEqual({ ...play, legendaryActions: 2, inLair: true });
    expect(parseNpcStatBlockPlay({ ...play, legendaryActions: 0 })).toBeNull();
    expect(parseNpcStatBlockPlay({ ...play, inLair: false })).toBeNull();
    expect(parseNpcStatBlockPlay({ ...play, kind: undefined })).toBeNull();
    expect(parseNpcStatBlockPlay({ version: 1, damage: 0, tempHp: 0, tempMax: 0, deathSaves: {} })).toBeNull();
  });

  it('applies companion rules and keeps the counters', () => {
    const play = spendLegendary(emptyStatBlockPlay(), 'legendaryActions', 3, 1);
    const hurt = withCompanion(play, (companion) => damageCompanion(companion, 10, 4));
    expect(hurt).toEqual({ ...emptyStatBlockPlay(), damage: 4, legendaryActions: 1 });
    expect(parseNpcStatBlockPlay(hurt)).toEqual(hurt);
  });

  it('counts legendary uses within their limits', () => {
    let play = emptyStatBlockPlay();
    play = spendLegendary(play, 'legendaryActions', 3, 5);
    expect(play.legendaryActions).toBe(3);
    play = spendLegendary(play, 'legendaryResistances', 3, 1);
    expect(startTurn(play)).toEqual({ ...emptyStatBlockPlay(), legendaryResistances: 1 });
    expect(restStatBlock(withCompanion(play, (companion) => damageCompanion(companion, 10, 6)))).toEqual(emptyStatBlockPlay());
    expect(setInLair(play, true).inLair).toBe(true);
    expect(setInLair(setInLair(play, true), false)).not.toHaveProperty('inLair');
  });
});

describe('legendary limits', () => {
  it('reads uses and lair uses from the stat block', () => {
    const limits = legendaryLimits(legendary);
    expect(limits).toEqual({ actions: { uses: 3, lair: 4 }, resistances: { uses: 3, lair: 4 } });
    expect(limitIn(limits.actions, true)).toBe(4);
    expect(limitIn(limits.resistances, false)).toBe(3);
    expect(legendaryLimits(goblin)).toEqual({ actions: null, resistances: null });
  });

  it('reads German homebrew and falls back to 3 uses', () => {
    const german: MonsterData = {
      ...goblin,
      sections: {
        traits: { entries: [{ name: { de: 'Legendäre Resistenz (2-mal täglich)' }, text: { de: 'Text' } }] },
        legendaryActions: { intro: { de: 'Ohne Zahl.' }, entries: [{ name: { de: 'Hieb' }, text: { de: 'Text' } }] },
      },
    };
    expect(legendaryLimits(german)).toEqual({ actions: { uses: 3, lair: null }, resistances: { uses: 2, lair: null } });
  });
});

describe('stat block attacks', () => {
  it('reads English first and German otherwise', () => {
    expect(entryAttack(goblin.sections.actions!.entries[0])).toEqual({ toHit: 4, damage: '1d6+2', reach: 5 });
    expect(entryAttack({ name: { de: 'Hieb' }, text: { de: '*Nahkampfangriffswurf:* +6, Reichweite 1,5 m. *Treffer:* 9 (2W6+2) Hiebschaden.' } })).toEqual({ toHit: 6, damage: '2d6+2', reach: 5 });
  });
});

describe('kinds of the combat sections', () => {
  it('never mistakes one kind for the other', () => {
    expect(parsePlayState(emptyStatBlockPlay())).toBeNull();
    expect(parseNpcStatBlockPlay(emptyPlayState())).toBeNull();
    expect(parseSectionValue('sheet', npcStatBlockSheet({ en: 'Goblin' }, goblin, 'new'))).toBeNull();
  });
});

describe('limited entries', () => {
  const entry = (en: string, de?: string) => ({ name: { en, ...(de ? { de } : {}) }, text: { en: 'Text' } });
  it('reads Recharge, rest and per-day limits in both languages', () => {
    expect(entryLimit(entry('Fire Breath (Recharge 5–6)'))).toEqual({ kind: 'recharge', min: 5 });
    expect(entryLimit({ name: { de: 'Verstörendes Antlitz (Aufladung 6)' }, text: { de: 'Text' } })).toEqual({ kind: 'recharge', min: 6 });
    expect(entryLimit(entry('Phantoms (Recharge after a Short or Long Rest)'))).toEqual({ kind: 'rest' });
    expect(entryLimit({ name: { de: 'Wüten (1-mal täglich)' }, text: { de: 'Text' } })).toEqual({ kind: 'day', uses: 1 });
    expect(entryLimit(entry('Nightmare Haunting (1/Day; Requires Soul Bag)'))).toEqual({ kind: 'day', uses: 1 });
    expect(entryLimit(entry('Legendary Resistance (3/Day)'))).toBeNull();
    expect(entryLimit(entry('Bite (Wolf or Hybrid Form Only)'))).toBeNull();
  });

  it('tracks spent uses and returns them with a long rest', () => {
    const data: MonsterData = { ...goblin, sections: { ...goblin.sections, bonusActions: { entries: [entry('Rage (2/Day)'), entry('Roar (Recharge 6)')] } } };
    const limited = limitedEntries(data);
    expect(limited.map(({ key, limit }) => [key, limit])).toEqual([
      ['bonusActions:rage (2/day)', { kind: 'day', uses: 2 }],
      ['bonusActions:roar (recharge 6)', { kind: 'recharge', min: 6 }],
    ]);
    let play = setUsed(emptyStatBlockPlay(), limited[0].key, 5, limited[0].limit);
    play = setUsed(play, limited[1].key, 1, limited[1].limit);
    expect(play.used).toEqual({ 'bonusActions:rage (2/day)': 2, 'bonusActions:roar (recharge 6)': 1 });
    expect(parseNpcStatBlockPlay(play)).toEqual(play);
    expect(setUsed(play, limited[1].key, 0, limited[1].limit).used).toEqual({ 'bonusActions:rage (2/day)': 2 });
    expect(restStatBlock(play)).toEqual(emptyStatBlockPlay());
    expect(parseNpcStatBlockPlay({ ...play, used: {} })).toBeNull();
    expect(parseNpcStatBlockPlay({ ...play, used: { x: 0 } })).toBeNull();
  });
});
