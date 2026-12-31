import { describe, expect, it } from 'vitest';
import {
  creatureAttack,
  damageCompanion,
  emptyCompanionPlay,
  healCompanion,
  hitEffect,
  parseCompanionPlay,
  setCompanionCondition,
  setCompanionNotes,
  setCompanionTempHp,
} from '../companions';
import monsterTable from '../../../data/srd/5.2.1/monsters.json';
import { companionPlay, emptyPlayState, keepCompanions, longRest, parsePlayState, setCompanionPlay, type PlayLimits } from '../state';
import {
  addCompanion,
  creatureSlug,
  parseCompanions,
} from '../../rules/srd521/companions';

const limits: PlayLimits = { maxHp: 10, conModifier: 0, slots: [], pact: null, hitDice: [], uses: [], freeCasts: [] };
const HORSE = 'srd:monster:riding-horse';

const monsters: readonly { slug: string; data: { sections: Record<string, { entries: { name: { en: string }; text: { en: string; de: string } }[] } | undefined> } }[] = monsterTable;

describe('companion list', () => {
  it('adds companions of SRD stat blocks only', () => {
    const list = addCompanion([], HORSE, '  Storm  ', 'abc');
    expect(list).toEqual([{ id: 'abc', creature: HORSE, name: 'Storm' }]);
    expect(addCompanion(list, 'srd:spell:fire-bolt', 'Spark')).toHaveLength(1);
    expect(addCompanion(list, HORSE, '   ')).toHaveLength(1);
    expect(addCompanion(list, HORSE, 'Again', 'abc')).toHaveLength(1);
    expect(creatureSlug(HORSE)).toBe('riding-horse');
  });

  it('parses strictly', () => {
    expect(parseCompanions([{ id: 'abc', creature: HORSE, name: 'Storm' }])).toHaveLength(1);
    expect(parseCompanions([{ id: 'abc', creature: HORSE, name: 'Storm', extra: 1 }])).toBeNull();
    expect(parseCompanions([{ id: 'ABC', creature: HORSE, name: 'Storm' }])).toBeNull();
    expect(parseCompanions([{ id: 'abc', creature: 'campaign:x', name: 'Storm' }])).toBeNull();
    expect(parseCompanions([{ id: 'abc', creature: HORSE, name: 'Line\nbreak' }])).toBeNull();
    const twice = { id: 'abc', creature: HORSE, name: 'Storm' };
    expect(parseCompanions([twice, twice])).toBeNull();
  });
});

describe('companion play state', () => {
  it('takes damage on temporary hit points first and stops at 0', () => {
    let play = setCompanionTempHp(emptyCompanionPlay(), 5);
    play = damageCompanion(play, 13, 8);
    expect(play).toMatchObject({ tempHp: 0, tempMax: 0, damage: 3 });
    play = damageCompanion(play, 13, 50);
    expect(play.damage).toBe(13);
    expect(healCompanion(play, 4).damage).toBe(9);
  });

  it('keeps conditions in SRD order and drops empty notes', () => {
    let play = setCompanionCondition(emptyCompanionPlay(), 'prone', true);
    play = setCompanionCondition(play, 'blinded', true);
    expect(play.conditions).toEqual(['blinded', 'prone']);
    expect(setCompanionCondition(setCompanionCondition(play, 'blinded', false), 'prone', false)).not.toHaveProperty('conditions');
    expect(setCompanionNotes(play, '  ')).not.toHaveProperty('notes');
  });

  it('is stored in the play state only while something changed', () => {
    const hurt = damageCompanion(emptyCompanionPlay(), 13, 4);
    let state = setCompanionPlay(emptyPlayState(), 'abc', hurt);
    expect(companionPlay(state, 'abc').damage).toBe(4);
    expect(parsePlayState(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(setCompanionPlay(state, 'abc', emptyCompanionPlay())).not.toHaveProperty('companions');
    // A long rest restores companions too
    expect(longRest(state, limits)).not.toHaveProperty('companions');
    const noted = setCompanionPlay(state, 'abc', setCompanionNotes(hurt, 'Shy around fire'));
    expect(longRest(noted, limits).companions).toEqual({ abc: { damage: 0, tempHp: 0, tempMax: 0, notes: 'Shy around fire' } });
    state = setCompanionPlay(state, 'def', hurt);
    expect(Object.keys(keepCompanions(state, ['def']).companions ?? {})).toEqual(['def']);
  });

  it('rejects malformed companion play states', () => {
    expect(parseCompanionPlay({ damage: 1, tempHp: 2, tempMax: 1 })).toBeNull();
    expect(parseCompanionPlay({ damage: 1, tempHp: 0, tempMax: 0, conditions: [] })).toBeNull();
    expect(parseCompanionPlay({ damage: 1, tempHp: 0, tempMax: 0, extra: true })).toBeNull();
    const state = { ...emptyPlayState(), companions: { 'Bad id': { damage: 1, tempHp: 0, tempMax: 0 } } };
    expect(parsePlayState(state)).toBeNull();
    expect(parsePlayState({ ...emptyPlayState(), companions: {} })).toBeNull();
  });
});

describe('attacks from stat block texts', () => {
  it('reads the attack bonus and the damage dice', () => {
    expect(creatureAttack('*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 7 (1d8 + 3) Bludgeoning damage.')).toEqual({ toHit: 5, damage: '1d8+3', reach: 5 });
    expect(creatureAttack('*Melee Attack Roll:* +13, reach 5 ft. Hit: 23 (4d6 + 9) Slashing damage. If the target is Huge, it has the Grappled condition.')).toEqual({
      toHit: 13,
      damage: '4d6+9',
      reach: 5,
    });
    expect(creatureAttack('*Ranged Attack Roll:* +4, range 80/320 ft. *Hit:* 5 (1d6 + 2) Piercing damage plus 7 (2d6) Poison damage.')).toEqual({
      toHit: 4,
      damage: '1d6+2+2d6',
      ranged: true,
      range: [80, 320],
    });
    // Melee or Ranged attacks (Javelin) count as melee
    expect(creatureAttack('*Melee or Ranged Attack Roll:* +9, reach 5 ft. or range 150 ft. *Hit:* 27 (4d10 + 5) Force damage.')).toEqual({ toHit: 9, damage: '4d10+5', reach: 5, range: [150, 150] });
    expect(creatureAttack('*Melee Attack Roll:* −1, reach 5 ft. *Hit:* 1 (1d4 − 1) Bludgeoning damage.')).toEqual({ toHit: -1, damage: '1d4-1', reach: 5 });
  });

  it('keeps alternatives out of the damage and skips actions without an attack roll', () => {
    expect(
      creatureAttack('*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 7 (1d8 + 3) Bludgeoning damage, or 8 (1d10 + 3) Bludgeoning damage if used with two hands.'),
    ).toEqual({ toHit: 5, damage: '1d8+3', reach: 5 });
    expect(creatureAttack('The roc makes two Beak attacks.')).toBeNull();
    expect(creatureAttack('*Melee Attack Roll:* +3, reach 5 ft. *Hit:* The target has the Prone condition.')).toEqual({ toHit: 3, damage: null, reach: 5 });
  });

  it('reads the SRD 5.1 wording', () => {
    expect(creatureAttack('*Melee Weapon Attack:* +5 to hit, reach 5 ft., one target. *Hit:* 9 (1d12 + 3) slashing damage.')).toEqual({ toHit: 5, damage: '1d12+3', reach: 5 });
    expect(creatureAttack('*Ranged Weapon Attack:* +4 to hit, range 30/120 ft., one creature. *Hit:* 4 (1d4 + 2) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or be poisoned for 1 minute.')).toEqual({
      toHit: 4,
      damage: '1d4+2',
      ranged: true,
      range: [30, 120],
    });
    expect(creatureAttack('*Melee or Ranged Weapon Attack:* +4 to hit, reach 5 ft. or range 30/120 ft., one target. *Hit:* 5 (1d6 + 2) piercing damage, or 9 (2d6 + 2) piercing damage while enlarged.')).toEqual({
      toHit: 4,
      damage: '1d6+2',
      reach: 5,
      range: [30, 120],
    });
    expect(creatureAttack('Ranged Spell Attack: +5 to hit, range 120 ft., one target. Hit: 10 (3d6) fire damage.')).toEqual({ toHit: 5, damage: '3d6', ranged: true, range: [120, 120] });
  });

  it('names what a hit does besides its damage', () => {
    expect(hitEffect('*Melee Attack Roll:* +13, reach 5 ft. *Hit:* 23 (4d6 + 9) Slashing damage. If the target is Huge, it has the Grappled condition.')).toBe('If the target is Huge, it has the Grappled condition.');
    expect(hitEffect('*Nahkampfangriffswurf:* +3, Reichweite 1,5 m. *Treffer:* 4 (1W6+1) Stichschaden. Das Ziel ist liegend.')).toBe('Das Ziel ist liegend.');
    expect(hitEffect('*Melee Attack Roll:* +3, reach 5 ft. *Hit:* The target has the Prone condition.')).toBe('The target has the Prone condition.');
    expect(hitEffect('*Melee Attack Roll:* +5, reach 5 ft. *Hit:* 7 (1d8 + 3) Bludgeoning damage.')).toBeNull();
    expect(hitEffect('The roc makes two Beak attacks.')).toBeNull();
  });

  it('reads German stat blocks', () => {
    expect(creatureAttack('*Nahkampfangriffswurf:* +5, Reichweite 1,5 m. *Treffer:* 6 (1W6+3) Hiebschaden.')).toEqual({ toHit: 5, damage: '1d6+3', reach: 5 });
    expect(creatureAttack('*Fernkampfangriffswurf:* +4, Reichweite 24/96 m. *Treffer:* 5 (1W6+2) Stichschaden plus 2 (1W4) Giftschaden.')).toEqual({
      toHit: 4,
      damage: '1d6+2+1d4',
      ranged: true,
      range: [80, 320],
    });
    expect(creatureAttack('*Nahkampfangriffswurf:* +5, Reichweite 1,5 m. *Treffer:* 7 (1W8 + 3) Wuchtschaden oder 8 (1W10 + 3) Wuchtschaden, wenn zweihändig geführt.')).toEqual({
      toHit: 5,
      damage: '1d8+3',
      reach: 5,
    });
    expect(creatureAttack('*Nah oder Fernkampfangriffswurf:* +5, Reichweite 3 m oder Reichweite 9/36 m. *Treffer:* 13 (3W6+3) Stichschaden.')).toEqual({ toHit: 5, damage: '3d6+3', reach: 10, range: [30, 120] });
  });

  it('reads the same reach and range from both languages of every SRD creature', () => {
    const entries = monsters.flatMap((monster) => Object.values(monster.data.sections).flatMap((section) => (section?.entries ?? []).map((entry) => ({ slug: monster.slug, ...entry }))));
    const read = (text: string) => {
      const attack = creatureAttack(text);
      return attack && { reach: attack.reach, range: attack.range, ranged: attack.ranged };
    };
    const attacks = entries.filter((entry) => read(entry.text.en));
    expect(attacks.length).toBeGreaterThan(400);
    // The German SRD prints other numbers for these three; the English text counts where both are there
    expect(attacks.filter((entry) => JSON.stringify(read(entry.text.en)) !== JSON.stringify(read(entry.text.de))).map((entry) => `${entry.slug}: ${entry.name.en}`)).toEqual(['clay-golem: Slam', 'guardian-naga: Bite', 'kraken: Tentacle']);
  });
});
