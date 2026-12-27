import { describe, expect, it } from 'vitest';
import { replacedPictures } from '../replacedPictures';

function setUp() {
  const removed: string[] = [];
  return { removed, pictures: replacedPictures((path) => removed.push(path)) };
}

describe('replacedPictures', () => {
  it('deletes a replaced portrait only once the character is stored with the new one', () => {
    const { removed, pictures } = setUp();
    pictures.replaced('old');
    expect(removed).toEqual([]);
    // A save that began before still names the old one
    pictures.stored('old');
    expect(removed).toEqual([]);
    pictures.stored('new');
    expect(removed).toEqual(['old']);
    pictures.stored('new');
    expect(removed).toEqual(['old']);
  });

  it('waits for the save and for the end of the undo time, in any order', () => {
    const first = setUp();
    first.pictures.replaced('a', true);
    first.pictures.release('a');
    expect(first.removed).toEqual([]);
    first.pictures.stored(null);
    expect(first.removed).toEqual(['a']);

    const second = setUp();
    second.pictures.replaced('a', true);
    second.pictures.stored(null);
    expect(second.removed).toEqual([]);
    second.pictures.release('a');
    expect(second.removed).toEqual(['a']);
  });

  it('keeps a portrait that came back, also when it was stored without it meanwhile', () => {
    const { removed, pictures } = setUp();
    pictures.replaced('a', true);
    pictures.stored(null);
    pictures.keep('a');
    pictures.stored('a');
    pictures.release('a');
    expect(removed).toEqual([]);
    pictures.replaced('a');
    pictures.stored('b');
    expect(removed).toEqual(['a']);
  });

  it('deletes every portrait of several changes before one save', () => {
    const { removed, pictures } = setUp();
    pictures.replaced('a');
    pictures.replaced('b');
    pictures.stored('c');
    expect(removed).toEqual(['a', 'b']);
  });
});
