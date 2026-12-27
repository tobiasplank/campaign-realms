/**
 * Finds and cuts the tiles of a painted picture sheet (plan
 * documentation/20261221_plan_next_stage/08_pictures.md, phase 1): four or
 * nine paintings in a frame of red or white lines. Works on raw RGB pixels,
 * so the tests paint their own sheets; reading and writing files stands in
 * split.ts.
 */
export interface Pixels {
  /** Three bytes per pixel, row after row */
  data: Uint8Array;
  width: number;
  height: number;
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export type FrameColor = 'red' | 'white';

/** What the sheet's text asks for */
export interface Layout {
  columns: number;
  rows: number;
  /** Width by height of a tile */
  aspect: number;
}

/** A sheet that can't be cut cleanly; the message says why */
export class SheetError extends Error {}

/** Share of a row or column in the frame's color that makes it part of a line */
const LINE_SHARE = 0.9;
/** Tiles of one sheet differ by at most this share in width or height */
const SIZE_SPREAD = 0.02;
/** A tile's shape differs by at most this share from the one asked for; the rest is cut off. Painted wide tiles come up to 5 % too wide */
const ASPECT_SPREAD = 0.08;
/** Always cut from each side: the soft edge of the line and the bare paper or canvas painters leave there */
const TRIM_SHARE = 0.02;
/** Most that is cut from a side when frame color remains */
const TRIM_MAX_SHARE = 0.05;
/** Share of an edge that may look like the frame */
const EDGE_SHARE = 0.01;
/**
 * Unbroken share of an edge in the frame's color that is a line of the frame.
 * Flames and red cloth that a painting carries to its edge stay far below
 * (at most a tenth on the sheets painted so far)
 */
const EDGE_LINE_SHARE = 0.25;

const isFrame: Record<FrameColor, (r: number, g: number, b: number) => boolean> = {
  red: (r, g, b) => r > 190 && g < 80 && b < 80,
  white: (r, g, b) => Math.min(r, g, b) > 238,
};
/** Frame color mixed with the painting beside it, as the soft edge of a line shows it */
const isMixed: Record<FrameColor, (r: number, g: number, b: number) => boolean> = {
  red: (r, g, b) => r > 150 && r - Math.max(g, b) > 105,
  // White symbols and light paint may touch an edge of their own; only a full line counts there
  white: isFrame.white,
};

/** Runs of `true`, as [start, end) */
function runs(flags: readonly boolean[]): [number, number][] {
  const found: [number, number][] = [];
  for (let at = 0; at < flags.length; at++) {
    if (!flags[at]) continue;
    const start = at;
    while (at < flags.length && flags[at]) at++;
    found.push([start, at]);
  }
  return found;
}

/** The stretches between the lines along one axis */
function stretches(sheet: Pixels, color: FrameColor, axis: 'x' | 'y', count: number): [number, number][] {
  const [length, across] = axis === 'x' ? [sheet.width, sheet.height] : [sheet.height, sheet.width];
  const line = Array.from({ length }, (_, at) => {
    let framed = 0;
    for (let other = 0; other < across; other++) {
      const pixel = (axis === 'x' ? other * sheet.width + at : at * sheet.width + other) * 3;
      if (isFrame[color](sheet.data[pixel], sheet.data[pixel + 1], sheet.data[pixel + 2])) framed++;
    }
    return framed / across >= LINE_SHARE;
  });
  const between = runs(line.map((value) => !value)).filter(([start, end]) => end - start > length / count / 4);
  const name = axis === 'x' ? 'columns' : 'rows';
  if (between.length !== count) throw new SheetError(`${between.length} ${name} found, ${count} expected: a line of the frame is missing or broken`);
  if (between[0][0] === 0 || between[count - 1][1] === length) throw new SheetError(`the outer line of the frame is missing beside the ${name}`);
  return between;
}

/** The color of the frame: whichever the outermost pixels have */
export function frameColor(sheet: Pixels): FrameColor {
  const share = (color: FrameColor) => {
    let framed = 0;
    for (let x = 0; x < sheet.width; x++) {
      const pixel = (Math.min(3, sheet.height - 1) * sheet.width + x) * 3;
      if (isFrame[color](sheet.data[pixel], sheet.data[pixel + 1], sheet.data[pixel + 2])) framed++;
    }
    return framed / sheet.width;
  };
  const found = (['red', 'white'] as const).find((color) => share(color) >= LINE_SHARE);
  if (!found) throw new SheetError('no red or white frame at the edge of the sheet');
  return found;
}

type Side = 'left' | 'top' | 'right' | 'bottom';
const SIDES: readonly Side[] = ['left', 'top', 'right', 'bottom'];

/** How much of a side's outermost pixels still looks like the frame: all of them together and the longest unbroken line, as shares */
function frameAtSide(sheet: Pixels, box: Box, side: Side, color: FrameColor): { all: number; line: number } {
  const upright = side === 'left' || side === 'right';
  const length = upright ? box.height : box.width;
  const framed = Array.from({ length }, (_, at) => {
    const x = upright ? (side === 'left' ? box.left : box.left + box.width - 1) : box.left + at;
    const y = upright ? box.top + at : side === 'top' ? box.top : box.top + box.height - 1;
    const pixel = (y * sheet.width + x) * 3;
    return isMixed[color](sheet.data[pixel], sheet.data[pixel + 1], sheet.data[pixel + 2]);
  });
  const lines = runs(framed).map(([start, end]) => end - start);
  return { all: lines.reduce((sum, line) => sum + line, 0) / length, line: Math.max(0, ...lines) / length };
}

function shrink(box: Box, side: Side, by: number): Box {
  if (side === 'left') return { ...box, left: box.left + by, width: box.width - by };
  if (side === 'top') return { ...box, top: box.top + by, height: box.height - by };
  return side === 'right' ? { ...box, width: box.width - by } : { ...box, height: box.height - by };
}

/**
 * Cuts the soft edge off every side, further where frame color remains. Where
 * red is still there after the deepest cut, an unbroken line is the frame and
 * the sheet is refused; anything shorter is painted (flames, cloth) and stays.
 */
function trimmed(sheet: Pixels, tile: Box, color: FrameColor, name: string): Box {
  const short = Math.min(tile.width, tile.height);
  const first = Math.max(3, Math.round(short * TRIM_SHARE));
  let box = tile;
  for (const side of SIDES) box = shrink(box, side, first);
  // White symbols that reach an edge are no frame; the first cut is all a white line needs
  if (color === 'white') return box;
  for (const side of SIDES) {
    let cut = first;
    let left = frameAtSide(sheet, box, side, color);
    while (left.all > EDGE_SHARE && cut + 1 <= short * TRIM_MAX_SHARE) {
      cut++;
      box = shrink(box, side, 1);
      left = frameAtSide(sheet, box, side, color);
    }
    if (left.all > EDGE_SHARE && left.line >= EDGE_LINE_SHARE) throw new SheetError(`${name}: frame color remains at the ${side} edge`);
  }
  return box;
}

/** The largest box of the given shape in `box`: in the middle, of wide pictures at the right, where creatures stand */
function shaped(box: Box, aspect: number): Box {
  const width = Math.min(box.width, Math.round(box.height * aspect));
  const height = Math.min(box.height, Math.round(width / aspect));
  return { left: box.left + (aspect > 1 ? box.width - width : Math.floor((box.width - width) / 2)), top: box.top + Math.floor((box.height - height) / 2), width, height };
}

/** The tiles of a sheet, left to right, top row first, without any of the frame; throws a `SheetError` when they are not clean */
export function findTiles(sheet: Pixels, { columns, rows, aspect }: Layout): { color: FrameColor; tiles: Box[] } {
  const color = frameColor(sheet);
  const across = stretches(sheet, color, 'x', columns);
  const down = stretches(sheet, color, 'y', rows);
  for (const [name, sizes] of [['wide', across], ['high', down]] as const) {
    const lengths = sizes.map(([start, end]) => end - start);
    const [least, most] = [Math.min(...lengths), Math.max(...lengths)];
    if (most - least > most * SIZE_SPREAD) throw new SheetError(`the tiles are ${least} to ${most} pixels ${name}`);
  }
  const tiles = down.flatMap(([top, bottom], row) =>
    across.map(([left, right], column) => {
      const name = `tile ${row * columns + column + 1}`;
      const box = { left, top, width: right - left, height: bottom - top };
      const shape = box.width / box.height;
      if (Math.abs(shape / aspect - 1) > ASPECT_SPREAD) throw new SheetError(`${name} is ${box.width} x ${box.height}, the text asks for ${aspect.toFixed(2)} to 1`);
      return shaped(trimmed(sheet, box, color, name), aspect);
    }),
  );
  return { color, tiles };
}

/** The square at the right edge of a wide picture, where creatures stand (plan 08, section 2b), in shares of the picture as crops are stored */
export function rightSquare(tile: Pick<Box, 'width' | 'height'>): { x: number; y: number; width: number; height: number } {
  const width = Math.min(1, tile.height / tile.width);
  return { x: 1 - width, y: 0, width, height: 1 };
}
