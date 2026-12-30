import { describe, expect, it } from 'vitest';
import { castAnnouncement, diceFormula, sheetRollAnnouncement } from '../rollAnnounce';
import { parseRollMessage, rollTotal, ROLL_MESSAGE_VERSION, showsInStream } from '../rollStream';

const roll = { v: ROLL_MESSAGE_VERSION, characterName: 'Mira', occasion: { kind: 'hit-points', level: 3 }, formula: '1d8', groups: [[6]] };

describe('parseRollMessage', () => {
  it('accepts rolls of this version', () => {
    expect(parseRollMessage(roll)).toEqual(roll);
    expect(parseRollMessage({ ...roll, occasion: { kind: 'ability-scores' }, formula: '4d6', groups: [[1, 2, 3, 4], [6, 6, 6, 6]] })).not.toBeNull();
    expect(rollTotal(roll)).toBe(6);
    expect(diceFormula([8, 8, 6])).toBe('2d8+1d6');
  });

  it('rejects unknown keys, wrong versions, sizes and dice', () => {
    expect(parseRollMessage({ ...roll, extra: true })).toBeNull();
    expect(parseRollMessage({ ...roll, occasion: { kind: 'hit-points', level: 3, extra: 1 } })).toBeNull();
    expect(parseRollMessage({ ...roll, occasion: { kind: 'ability-scores', level: 2 } })).toBeNull();
    expect(parseRollMessage({ ...roll, occasion: { kind: 'hit-points', level: 21 } })).toBeNull();
    expect(parseRollMessage({ ...roll, v: 2 })).toBeNull();
    expect(parseRollMessage({ ...roll, formula: '1d8; drop' })).toBeNull();
    expect(parseRollMessage({ ...roll, characterName: 'x'.repeat(201) })).toBeNull();
    expect(parseRollMessage({ ...roll, groups: [] })).toBeNull();
    expect(parseRollMessage({ ...roll, groups: [[0]] })).toBeNull();
    expect(parseRollMessage({ ...roll, groups: [Array(41).fill(1)] })).toBeNull();
    expect(parseRollMessage(null)).toBeNull();
  });
});

describe('sheet rolls and casts (plan 20261215_plan_play_streams_and_casting.md)', () => {
  const sheet = { v: ROLL_MESSAGE_VERSION, characterName: 'Bram', occasion: { kind: 'sheet', roll: 'attack', label: 'Warhammer' }, formula: '1d20+5', groups: [[14, 3]], modifier: 5, total: 19, mode: 'advantage' };
  const cast = { v: ROLL_MESSAGE_VERSION, characterName: 'Bram', occasion: { kind: 'cast', spell: 'Mending', level: 0 }, formula: '', groups: [] };

  it('accepts sheet rolls with their total, mode and natural result', () => {
    expect(parseRollMessage(sheet)).toEqual(sheet);
    expect(parseRollMessage({ ...sheet, natural: 'critical' })).not.toBeNull();
    expect(parseRollMessage({ ...sheet, formula: '1d20-1', modifier: -1, total: 13 })).not.toBeNull();
    // A fixed amount (unarmed strike) has no dice
    expect(parseRollMessage({ ...sheet, formula: '3', groups: [[]], modifier: 3, total: 3, mode: undefined })).not.toBeNull();
    expect(rollTotal(sheet)).toBe(19);
  });

  it('rejects sheet rolls without a total, with unknown kinds or extra keys', () => {
    expect(parseRollMessage({ ...sheet, total: undefined })).toBeNull();
    expect(parseRollMessage({ ...sheet, occasion: { kind: 'sheet', roll: 'fireball', label: 'x' } })).toBeNull();
    expect(parseRollMessage({ ...sheet, occasion: { kind: 'sheet', roll: 'attack', label: ' ' } })).toBeNull();
    expect(parseRollMessage({ ...sheet, occasion: { ...sheet.occasion, extra: 1 } })).toBeNull();
    expect(parseRollMessage({ ...sheet, mode: 'normal' })).toBeNull();
    expect(parseRollMessage({ ...sheet, total: 1e9 })).toBeNull();
    // Wizard occasions never carry sheet fields
    expect(parseRollMessage({ ...roll, total: 6 })).toBeNull();
  });

  it('accepts casts without dice, with an optional repair', () => {
    expect(parseRollMessage(cast)).toEqual(cast);
    const repair = { ...cast, occasion: { ...cast.occasion, repair: { character: 'Mira', item: 'Rope' } } };
    expect(parseRollMessage(repair)).toEqual(repair);
    // Cast by another character (repair offers, phase R)
    const offered = { ...cast, occasion: { ...cast.occasion, repair: { character: 'Mira', item: 'Rope', caster: 'Lia' } } };
    expect(parseRollMessage(offered)).toEqual(offered);
    expect(parseRollMessage({ ...cast, occasion: { ...cast.occasion, repair: { character: 'Mira', item: 'Rope', caster: '' } } })).toBeNull();
  });

  it('rejects casts with dice or wrong levels', () => {
    expect(parseRollMessage({ ...cast, formula: '1d4', groups: [[2]] })).toBeNull();
    expect(parseRollMessage({ ...cast, occasion: { ...cast.occasion, level: 10 } })).toBeNull();
    expect(parseRollMessage({ ...cast, occasion: { ...cast.occasion, repair: { character: 'Mira' } } })).toBeNull();
    // A roll (not a cast) still needs dice
    expect(parseRollMessage({ ...roll, groups: [] })).toBeNull();
  });

  it('builds announcements from sheet entries and casts', () => {
    const entry = { id: 'x', at: 0, kind: 'save' as const, source: 'Bram', label: 'Wisdom save', formula: '1d20+2', mode: 'normal' as const, dice: [12], modifier: 2, total: 14 };
    expect(sheetRollAnnouncement(entry)).toEqual({ occasion: { kind: 'sheet', roll: 'save', label: 'Wisdom save' }, formula: '1d20+2', dice: [12], modifier: 2, total: 14 });
    expect(sheetRollAnnouncement({ ...entry, part: 'Radiant' }).occasion).toMatchObject({ label: 'Wisdom save · Radiant' });
    expect(castAnnouncement('Light', 0)).toEqual({ occasion: { kind: 'cast', spell: 'Light', level: 0 }, formula: '', dice: [] });
  });
});

describe('answers to asked rolls', () => {
  const ASK = '01900000-0000-7000-8000-000000000002';
  const sheet = { v: ROLL_MESSAGE_VERSION, characterName: 'Bram', occasion: { kind: 'sheet', roll: 'save', label: 'Dexterity save' }, formula: '1d20', groups: [[9]], modifier: 0, total: 9 };
  const none = { v: ROLL_MESSAGE_VERSION, characterName: 'Bram', occasion: { kind: 'unrolled', label: 'Dexterity save', fails: ['stunned'] }, formula: '', groups: [], ask: ASK };

  it('name the request', () => {
    expect(parseRollMessage({ ...sheet, ask: ASK })).toMatchObject({ ask: ASK, total: 9 });
    expect(parseRollMessage(none)).toMatchObject({ occasion: { fails: ['stunned'] }, ask: ASK });
    expect(parseRollMessage({ ...none, occasion: { kind: 'unrolled', label: 'x' } })).not.toBeNull();
  });

  it('are refused in any other shape', () => {
    expect(parseRollMessage({ ...sheet, ask: 'x' })).toBeNull();
    expect(parseRollMessage({ ...roll, ask: ASK })).toBeNull();
    expect(parseRollMessage({ ...none, ask: undefined })).toBeNull();
    expect(parseRollMessage({ ...none, total: 3 })).toBeNull();
    expect(parseRollMessage({ ...none, groups: [[3]] })).toBeNull();
    for (const fails of [[], ['sleepy'], ['stunned', 'stunned'], 'stunned']) expect(parseRollMessage({ ...none, occasion: { ...none.occasion, fails } })).toBeNull();
  });

  it('show in the stream unless somebody declined', () => {
    expect([sheet, none, { occasion: { kind: 'unrolled', label: 'x' } }].map((entry) => showsInStream(entry as Parameters<typeof showsInStream>[0]))).toEqual([true, true, false]);
  });
});
