import { describe, expect, it } from 'vitest';
import { ALBUM_LIMITS, albumOf, beside, movedTo, NO_ALBUMS, parseAlbums, renamed, searched, sorted, withAlbum, withoutAlbum, withoutPictures } from '../albums';
import type { ScenePicturePayload } from '../piece';
import { shares } from '../space';

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [mill, faces] = [id(101), id(102)];
const two = withAlbum(withAlbum(NO_ALBUMS, mill, 'Mill'), faces, 'Faces');
const picture = (n: number, words: Partial<ScenePicturePayload> = {}) => ({ id: id(n), payload: { image: { path: `i${n}` }, preview: { path: `p${n}` }, ...words } as ScenePicturePayload });

describe('parseAlbums', () => {
  const album = { id: mill, name: 'Mill', items: [id(1)] };
  it('reads what it writes', () => {
    expect(parseAlbums({ v: 1, albums: [album] })).toEqual({ v: 1, albums: [album] });
    expect(parseAlbums({ v: 1, albums: [] })).toEqual(NO_ALBUMS);
  });
  it.each([
    ['an unknown key', { v: 1, albums: [], more: 1 }],
    ['an unknown key in an album', { v: 1, albums: [{ ...album, parent: faces }] }],
    ['an empty name', { v: 1, albums: [{ ...album, name: ' ' }] }],
    ['a long name', { v: 1, albums: [{ ...album, name: 'x'.repeat(ALBUM_LIMITS.name + 1) }] }],
    ['no id', { v: 1, albums: [{ ...album, items: ['x'] }] }],
    ['a picture in two albums', { v: 1, albums: [album, { ...album, id: faces }] }],
    ['an album twice', { v: 1, albums: [album, { ...album, items: [] }] }],
    ['too many albums', { v: 1, albums: Array.from({ length: ALBUM_LIMITS.albums + 1 }, (_, n) => ({ id: id(n), name: 'x', items: [] })) }],
    ['too many pictures', { v: 1, albums: [{ ...album, items: Array.from({ length: ALBUM_LIMITS.items + 1 }, (_, n) => id(n)) }] }],
  ])('refuses %s', (_what, value) => expect(parseAlbums(value)).toBeNull());
});

describe('changing albums', () => {
  it('keeps a picture in one album only', () => {
    const first = movedTo(two, [id(1), id(2)], mill);
    const next = movedTo(first, [id(2), id(3)], faces);
    expect(next.albums.map(({ items }) => items)).toEqual([[id(1)], [id(2), id(3)]]);
    expect(albumOf(next, id(2))?.id).toBe(faces);
    expect(movedTo(next, [id(2)], null).albums[1]?.items).toEqual([id(3)]);
  });
  it('changes nothing for an album that is gone, full or holds them already', () => {
    const first = movedTo(two, [id(1)], mill);
    expect(movedTo(first, [id(1)], id(9))).toBe(first);
    expect(movedTo(first, [id(1)], mill)).toBe(first);
    const full = { v: 1 as const, albums: [{ id: mill, name: 'Mill', items: Array.from({ length: ALBUM_LIMITS.items }, (_, n) => id(1000 + n)) }] };
    expect(movedTo(full, [id(1)], mill)).toBe(full);
  });
  it('keeps the pictures of an album that is deleted', () => {
    const next = withoutAlbum(movedTo(two, [id(1)], mill), mill);
    expect(sorted(next, [picture(1)]).loose).toHaveLength(1);
  });
  it('renames, and leaves alone what stays the same', () => {
    expect(renamed(two, mill, 'Old mill').albums[0]?.name).toBe('Old mill');
    expect(renamed(two, mill, 'Mill')).toBe(two);
    expect(withoutPictures(two, [id(1)])).toBe(two);
  });
});

describe('looking at albums', () => {
  const albums = movedTo(two, [id(2), id(7), id(1)], mill);
  const pictures = [picture(1, { name: 'Old harbour' }), picture(2, { line: 'The road to Millbrook' }), picture(3, { note: 'Trap at the harbour' })];
  it('skips pictures that are gone and keeps the order of the album', () => {
    const { albums: placed, loose } = sorted(albums, pictures);
    expect(placed[0]?.pictures.map((entry) => entry.id)).toEqual([id(2), id(1)]);
    expect(loose.map((entry) => entry.id)).toEqual([id(3)]);
  });
  it('leafs from the picture shown, and starts with the first', () => {
    const ids = [id(2), id(1), id(3)];
    expect(beside(ids, id(1))).toEqual({ previous: id(2), next: id(3) });
    expect([beside(ids, null), beside(ids, id(9))]).toEqual([{ previous: null, next: id(2) }, { previous: null, next: id(2) }]);
    expect(beside(ids, id(3)).next).toBeNull();
    expect(beside([], null)).toEqual({ previous: null, next: null });
  });
  it('finds names, lines, notes and albums', () => {
    const places = sorted(albums, pictures);
    expect(searched(places, 'HARBOUR').pictures.map((entry) => entry.id)).toEqual([id(1), id(3)]);
    expect(searched(places, 'trap harbour').pictures).toHaveLength(1);
    const mills = searched(places, 'mill');
    expect([mills.albums.length, mills.pictures.length]).toEqual([1, 1]);
  });
  it('says how much of the room lies here', () => {
    expect(shares({ used: 100, limit: 200, files: { i1: 30, p1: 5, other: 65 } }, [picture(1), picture(2)])).toEqual({ here: 35, other: 65 });
  });
});
