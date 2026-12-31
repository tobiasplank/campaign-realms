import { describe, expect, it } from 'vitest';
import { stepTo, typedEntry } from '../selectKeys';
import { chosenIndex } from '../selectList';

const PLACES = ['Mühle', 'Markt', 'Ägidienhof', 'Alte Brücke', 'Alte Mühle', 'Zisterne'];

describe('the keyboard in a list of choices', () => {
  it('goes entry by entry and stops at both ends', () => {
    expect(stepTo('ArrowDown', 0, 3)).toBe(1);
    expect(stepTo('ArrowDown', 2, 3)).toBe(2);
    expect(stepTo('ArrowUp', 0, 3)).toBe(0);
    expect(stepTo('PageDown', 5, 100)).toBe(15);
    expect(stepTo('PageUp', 5, 100)).toBe(0);
    expect(stepTo('End', 0, 100)).toBe(99);
    expect(stepTo('Home', 50, 100)).toBe(0);
  });

  it('leaves other keys alone', () => {
    for (const key of ['Enter', 'a', 'toString', 'Escape']) expect(stepTo(key, 0, 3)).toBeNull();
  });

  it('finds entries by what is typed, with or without marks on the letters', () => {
    expect(typedEntry(PLACES, 5, 'mü')).toBe(0);
    expect(typedEntry(PLACES, 0, 'agi')).toBe(2);
    expect(typedEntry(PLACES, 0, 'alte m')).toBe(4);
    expect(typedEntry(PLACES, 0, 'q')).toBe(-1);
    expect(typedEntry([], 0, 'a')).toBe(-1);
  });

  it('goes on to the next entry with the same letter again and stays where more letters still fit', () => {
    expect(typedEntry(PLACES, 0, 'm')).toBe(1);
    expect(typedEntry(PLACES, 1, 'mm')).toBe(0);
    expect(typedEntry(PLACES, 3, 'alt')).toBe(3);
  });
});

describe('the value of a select field', () => {
  const options = [
    { value: '', label: 'Kein Ort' },
    { value: 'a', label: 'Alte Brücke' },
  ];

  it('shows the first choice for a value that is none of them', () => {
    expect(chosenIndex({ options, value: 'a' })).toBe(1);
    expect(chosenIndex({ options, value: 'gone' })).toBe(0);
    expect(chosenIndex({ options: [], value: 'a' })).toBe(0);
  });
});
