/** Cutting picture sheets: clean tiles, no frame color left, and sheets that are not clean are refused */
import { describe, expect, it } from 'vitest';
import { isSquare, parseChoice, unknownTiles } from '../choice.ts';
import { findTiles, rightSquare, SheetError, type Layout, type Pixels } from '../sheet.ts';
import { entryNamed, parseSheetText, type Entry } from '../sheetText.ts';

type Color = readonly [number, number, number];
const RED: Color = [254, 0, 2];
const WHITE: Color = [252, 253, 252];

interface Painted {
  columns?: number;
  rows?: number;
  tile?: [number, number];
  line?: number;
  frame?: Color;
  /** Color at a place of a tile */
  paint?: (tile: number, x: number, y: number) => Color;
}

/** A sheet as the image model paints it: lines with a soft edge of two pixels */
function sheetOf({ columns = 2, rows = 2, tile: [wide, high] = [200, 200], line = 12, frame = RED, paint = () => [60, 80, 120] }: Painted = {}): Pixels {
  const width = columns * wide + (columns + 1) * line;
  const height = rows * high + (rows + 1) * line;
  const data = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [column, row] = [Math.floor(x / (wide + line)), Math.floor(y / (high + line))];
      const [inX, inY] = [(x % (wide + line)) - line, (y % (high + line)) - line];
      const inside = inX >= 0 && inY >= 0;
      const painted = inside ? paint(row * columns + column, inX, inY) : frame;
      const depth = Math.min(inX, inY, wide - 1 - inX, high - 1 - inY);
      const mix = inside && depth < 2 ? 0.5 : 0;
      data.set(painted.map((part, at) => Math.round(part * (1 - mix) + frame[at] * mix)), (y * width + x) * 3);
    }
  }
  return { data, width, height };
}

const square = (columns: number, rows: number): Layout => ({ columns, rows, aspect: 1 });

function colorsIn(sheet: Pixels, box: { left: number; top: number; width: number; height: number }): Set<string> {
  const colors = new Set<string>();
  for (let y = box.top; y < box.top + box.height; y++) for (let x = box.left; x < box.left + box.width; x++) colors.add([...sheet.data.subarray((y * sheet.width + x) * 3, (y * sheet.width + x) * 3 + 3)].join());
  return colors;
}

describe('findTiles', () => {
  it.each([
    ['red', RED],
    ['white', WHITE],
  ] as const)('cuts nine squares out of a %s frame, in reading order and without its color', (name, frame) => {
    const sheet = sheetOf({ columns: 3, rows: 3, frame, paint: (tile) => [10 + tile * 10, 90, 60] });
    const { color, tiles } = findTiles(sheet, square(3, 3));
    expect(color).toBe(name);
    expect(tiles.map((box) => [...colorsIn(sheet, box)])).toEqual(Array.from({ length: 9 }, (_, tile) => [`${10 + tile * 10},90,60`]));
    expect(tiles.every((box) => box.width === box.height && box.width >= 190)).toBe(true);
  });

  it('keeps the right side of wide tiles, where creatures stand', () => {
    const sheet = sheetOf({ tile: [186 * 2, 200] });
    const { tiles } = findTiles(sheet, { columns: 2, rows: 2, aspect: 16 / 9 });
    expect(tiles[0].width / tiles[0].height).toBeCloseTo(16 / 9, 1);
    expect(tiles[0].left + tiles[0].width).toBe(12 + 372 - 4);
  });

  it('cuts deeper where frame color runs into the painting', () => {
    const sheet = sheetOf({ paint: (tile, x) => (tile === 1 && x < 7 ? [220, 30, 30] : [60, 80, 120]) });
    const { tiles } = findTiles(sheet, square(2, 2));
    expect([...colorsIn(sheet, tiles[1])]).toEqual(['60,80,120']);
  });

  it('leaves white symbols and red paint inside a tile alone', () => {
    const symbol = sheetOf({ frame: WHITE, paint: (_, x, y) => (x > 60 && x < 140 && y > 20 && y < 180 ? [255, 255, 255] : [60, 80, 120]) });
    expect(findTiles(symbol, square(2, 2)).tiles).toHaveLength(4);
    const flame = sheetOf({ paint: (_, x, y) => (x > 60 && x < 140 && y > 60 && y < 140 ? [250, 20, 20] : [60, 80, 120]) });
    expect(findTiles(flame, square(2, 2)).tiles).toHaveLength(4);
  });

  it('lets flames burn up to the edge of a tile', () => {
    // Three tongues of fire at the left edge, each a tenth of the height, and one at the top
    const flames = sheetOf({
      paint: (tile, x, y) => (tile === 0 && ((x < 50 && y % 60 >= 20 && y % 60 < 40) || (y < 50 && x > 90 && x < 110)) ? [235, 90, 25] : [60, 80, 120]),
    });
    const { tiles } = findTiles(flames, square(2, 2));
    expect(tiles).toHaveLength(4);
    expect([...colorsIn(flames, tiles[0])]).toContain('235,90,25');
  });

  it.each<[string, Pixels, Layout, RegExp]>([
    ['a sheet without a frame', sheetOf({ frame: [60, 80, 120] }), square(2, 2), /no red or white frame/],
    ['other tiles than the text asks for', sheetOf(), square(3, 3), /2 columns found, 3 expected/],
    ['tiles of another shape', sheetOf({ tile: [260, 200] }), square(2, 2), /asks for 1\.00 to 1/],
    ['frame color far inside a tile', sheetOf({ paint: (tile, x) => (tile === 2 && x < 20 ? [220, 30, 30] : [60, 80, 120]) }), square(2, 2), /tile 3: frame color remains at the left edge/],
    ['a line of the frame along a part of a tile', sheetOf({ paint: (tile, x, y) => (tile === 1 && y >= 180 && x > 70 && x < 130 ? [220, 30, 30] : [60, 80, 120]) }), square(2, 2), /tile 2: frame color remains at the bottom edge/],
  ])('refuses %s', (_name, sheet, layout, message) => {
    expect(() => findTiles(sheet, layout)).toThrow(SheetError);
    expect(() => findTiles(sheet, layout)).toThrow(message);
  });

  it('refuses tiles of different sizes and a line that is painted over', () => {
    const uneven = sheetOf();
    // The middle line moves by eight pixels
    for (let y = 0; y < uneven.height; y++) {
      const row = y * uneven.width;
      for (let x = 212; x < 232; x++) uneven.data.set(x < 220 ? [60, 80, 120] : RED, (row + x) * 3);
    }
    expect(() => findTiles(uneven, square(2, 2))).toThrow(SheetError);
    const broken = sheetOf();
    for (let y = 40; y < 140; y++) for (let x = 212; x < 224; x++) broken.data.set([60, 80, 120], (y * broken.width + x) * 3);
    expect(() => findTiles(broken, square(2, 2))).toThrow(/1 columns found, 2 expected/);
  });
});

describe('rightSquare', () => {
  it('is as high as the picture and touches its right edge', () => {
    expect(rightSquare({ width: 1600, height: 900 })).toEqual({ x: 0.4375, y: 0, width: 0.5625, height: 1 });
  });
});

const wideText = (look: string, names: readonly string[]) => `A picture sheet: 4 wide tiles arranged in a grid of 2 columns and 2 rows. Every
tile is a landscape rectangle.

${look} (identical in every tile):
Something.

THE FOUR TILES, left to right, top row first:
${names.map((name, at) => `${at + 1}. ${name}: painted so. Mood: calm.`).join('\n')}`;

describe('parseSheetText', () => {
  it('reads shape, kind and names', () => {
    expect(parseSheetText(wideText('WIDE CREATURE FORMAT', ['Goblin Boss', 'Dretch', 'Spy', 'Guard']))).toEqual({
      layout: { columns: 2, rows: 2, aspect: 16 / 9 },
      kinds: ['monster'],
      names: ['Goblin Boss', 'Dretch', 'Spy', 'Guard'],
    });
  });

  it('refuses a text with tiles missing or without a known look', () => {
    expect(parseSheetText(wideText('WIDE CREATURE FORMAT', ['Goblin Boss', 'Dretch', 'Spy']))).toBeNull();
    expect(parseSheetText(wideText('SOME OTHER FORMAT', ['Goblin Boss', 'Dretch', 'Spy', 'Guard']))).toBeNull();
    expect(parseSheetText('THE SCENE: a street at night')).toBeNull();
  });
});

describe('entryNamed', () => {
  const entries: Entry[] = [
    { kind: 'item', slug: 'shield', name: 'Shield' },
    { kind: 'spell', slug: 'shield', name: 'Shield' },
    { kind: 'item', slug: 'thieves-tools', name: 'Thieves’ Tools' },
  ];

  it('finds an entry by its name, whatever the apostrophe, with rarity or school behind it', () => {
    expect(entryNamed("Thieves' Tools", ['item'], entries)?.slug).toBe('thieves-tools');
    expect(entryNamed('Shield, Abjuration', ['spell'], entries)).toEqual(entries[1]);
  });

  it('finds a name that is turned around, in the text or in the rules', () => {
    const lanterns: Entry[] = [
      { kind: 'item', slug: 'hooded-lantern', name: 'Hooded Lantern' },
      { kind: 'item', slug: 'crossbow-light', name: 'Crossbow, Light' },
    ];
    expect(entryNamed('Lantern, Hooded', ['item'], lanterns)?.slug).toBe('hooded-lantern');
    expect(entryNamed('Light Crossbow', ['item'], lanterns)?.slug).toBe('crossbow-light');
  });

  it('never guesses between two entries or for an unknown name', () => {
    expect(entryNamed('Shield', ['item', 'spell'], entries)).toBeNull();
    expect(entryNamed('Shielded', ['item'], entries)).toBeNull();
  });
});

describe('parseChoice', () => {
  const crop = { x: 0.5, y: 0, width: 0.36, height: 0.64 };

  it('reads left out tiles, crops and the day', () => {
    const choice = parseChoice({ leave: ['A:1'], avatar: { 'A:2': crop }, painted: '2026-12-24' });
    expect([...choice.leave]).toEqual(['A:1']);
    expect(choice.avatar.get('A:2')).toEqual(crop);
    expect(choice.painted).toBe('2026-12-24');
    expect(parseChoice({}).leave.size).toBe(0);
  });

  it.each<[string, unknown, RegExp]>([
    ['a misspelt key', { leaves: ['A:1'] }, /does not know "leaves"/],
    ['a single tile instead of a list', { leave: 'A:1' }, /no list/],
    ['a crop past the edge', { avatar: { 'A:2': { ...crop, x: 0.8 } } }, /crop of A:2/],
    ['an unknown key in a crop', { avatar: { 'A:2': { ...crop, w: 1 } } }, /crop of A:2/],
    ['an empty crop', { avatar: { 'A:2': { ...crop, width: 0 } } }, /crop of A:2/],
    ['no day', { painted: 'yesterday' }, /no day/],
    ['no object', [], /no object/],
  ])('refuses %s', (_name, value, message) => {
    expect(() => parseChoice(value)).toThrow(message);
  });

  it('names chosen tiles that no sheet has, and crops that are no square', () => {
    expect(unknownTiles(parseChoice({ leave: ['A:1', 'A:12'], avatar: { 'B:1': crop } }), new Set(['A:1', 'A:2']))).toEqual(['A:12', 'B:1']);
    expect(isSquare(crop, { width: 1600, height: 900 })).toBe(true);
    expect(isSquare(crop, { width: 900, height: 900 })).toBe(false);
  });
});
