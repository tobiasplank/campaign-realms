/**
 * Reads the text a sheet was painted from (plan
 * documentation/20261221_plan_next_stage/08_pictures.md, phase 1): how many
 * tiles of which shape it has and which SRD entry each of them shows.
 */
import type { Layout } from './sheet.ts';

/** Kinds of entries with a picture; `fog` are the shapes of creature types and of the unknown figure */
export type PictureKind = 'monster' | 'fog' | 'item' | 'spell' | 'feat' | 'subclass' | 'background' | 'language';

export interface SheetText {
  layout: Layout;
  /** Kinds the sheet can show, by the block that describes its look */
  kinds: readonly PictureKind[];
  /** Names in reading order */
  names: string[];
}

export interface Entry {
  kind: PictureKind;
  slug: string;
  name: string;
}

/** Blocks of 08a and the kinds painted with them, the first one found counts */
const LOOKS: readonly (readonly [RegExp, readonly PictureKind[]])[] = [
  [/^FOG FORMAT/m, ['fog']],
  [/^WIDE CREATURE FORMAT/m, ['monster']],
  [/^EMBLEM FORMAT/m, ['subclass', 'background', 'language']],
  [/^THE SUBJECT IS AN ABILITY/m, ['feat']],
  [/^THE SUBJECT IS A SPELL/m, ['spell']],
  [/^THE SUBJECT IS (AN EVERYDAY OBJECT|A MAGIC(AL)? ITEM)/m, ['item']],
  [/^PAINTED SUBJECT ON A WASH/m, ['item', 'spell', 'feat']],
];

/** Null when the text describes no sheet of tiles */
export function parseSheetText(text: string): SheetText | null {
  const grid = /(\d) (square|wide) tiles arranged in a\s+grid of (\d) columns and (\d) rows/.exec(text);
  const list = /^THE [A-Z]+ TILES[^\n]*:\s*\n([^]*)$/m.exec(text)?.[1];
  const kinds = LOOKS.find(([block]) => block.test(text))?.[1];
  if (!grid || !list || !kinds) return null;
  const [columns, rows] = [Number(grid[3]), Number(grid[4])];
  const lines = [...list.matchAll(/^(\d+)\. ([^:\n]+):/gm)];
  if (Number(grid[1]) !== columns * rows || lines.length !== columns * rows || lines.some((line, at) => Number(line[1]) !== at + 1)) return null;
  return { layout: { columns, rows, aspect: grid[2] === 'wide' ? 16 / 9 : 1 }, kinds, names: lines.map((line) => line[2].trim()) };
}

const plain = (name: string): string => name.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();

/** "Lantern, Hooded" as "Hooded Lantern" */
const turned = (name: string): string => name.replace(/^([^,]+), ([^,]+)$/, '$2 $1');

/** The one entry a tile's name means, also turned around ("Lantern, Hooded") or with its rarity or school behind it ("Fireball, Evocation"); null when there is none or more than one */
export function entryNamed(name: string, kinds: readonly PictureKind[], entries: readonly Entry[]): Entry | null {
  const own = entries.filter((entry) => kinds.includes(entry.kind));
  const ways: ((entry: Entry) => boolean)[] = [
    (entry) => plain(entry.name) === plain(name),
    (entry) => plain(turned(entry.name)) === plain(turned(name)),
    (entry) => plain(entry.name) === plain(name.replace(/,[^,]*$/, '')),
  ];
  const found = ways.map((way) => own.filter(way)).find((list) => list.length > 0) ?? [];
  return found.length === 1 ? found[0] : null;
}
