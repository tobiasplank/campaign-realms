/** Texts of two versions side by side (redesign, stage 10) */
import { describe, expect, it } from 'vitest';
import { changedPart, onlyFormattingDiffers, withoutMarks } from '../shownText';

describe('withoutMarks', () => {
  it('drops the marks and keeps the words', () => {
    expect(withoutMarks('**Using a Higher-Level Spell Slot.** The damage increases.')).toBe('Using a Higher-Level Spell Slot. The damage increases.');
    expect(withoutMarks('## Effects\nYou cast *light* or _mending_.')).toBe('Effects\nYou cast light or mending.');
    expect(withoutMarks('See [the rules](/rules).')).toBe('See the rules.');
  });

  it('leaves what is no pair of marks', () => {
    for (const text of ['2 * 3 * 4', 'one * star', 'snake_case_name', '- a list\n- of things', '']) expect(withoutMarks(text)).toBe(text);
  });
});

describe('changedPart', () => {
  it('names the words between the first and the last difference', () => {
    expect(changedPart('It takes 1d12 fire damage and glows.', 'It takes 1d10 fire damage and glows.')).toEqual({ before: 'It takes ', changed: '1d12', after: ' fire damage and glows.' });
  });

  it('is the whole text when nothing is alike', () => {
    expect(changedPart('90 feet', '')).toEqual({ before: '', changed: '90 feet', after: '' });
    expect(changedPart('90', '150')).toEqual({ before: '', changed: '90', after: '' });
  });

  it('names nothing when the texts are alike or only something is missing', () => {
    expect(changedPart('a b', 'a b').changed).toBe('');
    expect(changedPart('It burns.', 'It burns. It glows.').changed).toBe('');
  });

  it('never uses a word twice', () => {
    for (const [text, against] of [['a a', 'a a a'], ['a a a', 'a a'], ['x', 'x x']]) {
      const { before, changed, after } = changedPart(text, against);
      expect(before + changed + after).toBe(text);
    }
  });
});

describe('onlyFormattingDiffers', () => {
  it('finds texts that read alike but are written differently', () => {
    expect(onlyFormattingDiffers('It **burns** brightly.', 'It burns brightly.')).toBe(true);
    expect(onlyFormattingDiffers('## Effects\nIt burns.', 'Effects\n\nIt burns.')).toBe(true);
  });

  it('stays quiet when nothing or a word differs', () => {
    expect(onlyFormattingDiffers('It **burns**.', 'It **burns**.')).toBe(false);
    expect(onlyFormattingDiffers('It **burns**.', 'It glows.')).toBe(false);
    expect(onlyFormattingDiffers('', '')).toBe(false);
  });
});
