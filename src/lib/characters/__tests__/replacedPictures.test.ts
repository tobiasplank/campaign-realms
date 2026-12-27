import { describe, expect, it } from 'vitest';
import { removedPicture, replacedPictures, unstoredPictures } from '../replacedPictures';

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

describe('removedPicture', () => {
  const leave = (page: EventTarget) => page.dispatchEvent(new Event('pagehide'));

  it('deletes the file when the page is left while the removal can still be undone', () => {
    const { removed, pictures } = setUp();
    const page = new EventTarget();
    const picture = removedPicture(pictures, 'a', page);
    pictures.stored(null);
    expect(removed).toEqual([]);
    leave(page);
    expect(removed).toEqual(['a']);
    // The browser's back button may show the page and its toast again
    expect(picture.undo()).toBe(false);
    picture.settle();
    expect(removed).toEqual(['a']);
  });

  it('keeps the file of a page left before the card was stored without it', () => {
    const { removed, pictures } = setUp();
    const page = new EventTarget();
    const picture = removedPicture(pictures, 'a', page);
    leave(page);
    expect(removed).toEqual([]);
    expect(picture.undo()).toBe(true);
  });

  it('leaves an undone removal alone', () => {
    const { removed, pictures } = setUp();
    const page = new EventTarget();
    const picture = removedPicture(pictures, 'a', page);
    pictures.stored(null);
    expect(picture.undo()).toBe(true);
    pictures.stored('a');
    leave(page);
    expect(removed).toEqual([]);
  });

  it('works the same for a wizard that stores no card', () => {
    const removed: string[] = [];
    const pictures = unstoredPictures((path) => removed.push(path));
    const page = new EventTarget();
    const undone = removedPicture(pictures, 'a', page);
    expect(undone.undo()).toBe(true);
    leave(page);
    expect(removed).toEqual([]);
    const gone = removedPicture(pictures, 'b', page);
    leave(page);
    expect(gone.undo()).toBe(false);
    gone.settle();
    pictures.replaced('c');
    expect(removed).toEqual(['b', 'c']);
  });
});
