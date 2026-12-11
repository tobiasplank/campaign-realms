import { describe, expect, it } from 'vitest';
import type { MonsterData } from '../../srd/schema';
import { damageCompanion } from '../../play/companions';
import { emptyPlayState, parsePlayState } from '../../play/state';
import { parseSectionValue } from '../../characters/client';
import {
  emptyStatBlockPlay,
  entryAttack,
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
    expect(entryAttack(goblin.sections.actions!.entries[0])).toEqual({ toHit: 4, damage: '1d6+2' });
    expect(entryAttack({ name: { de: 'Hieb' }, text: { de: '*Nahkampfangriffswurf:* +6, Reichweite 1,5 m. *Treffer:* 9 (2W6+2) Hiebschaden.' } })).toEqual({ toHit: 6, damage: '2d6+2' });
  });
});

describe('kinds of the combat sections', () => {
  it('never mistakes one kind for the other', () => {
    expect(parsePlayState(emptyStatBlockPlay())).toBeNull();
    expect(parseNpcStatBlockPlay(emptyPlayState())).toBeNull();
    expect(parseSectionValue('sheet', npcStatBlockSheet({ en: 'Goblin' }, goblin, 'new'))).toBeNull();
  });
});
