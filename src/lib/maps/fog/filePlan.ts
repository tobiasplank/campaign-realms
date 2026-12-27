/**
 * Which files of a view a save writes anew (plan 20261225_plan_map_fog.md,
 * section 8). A file with a changed tile goes as a whole and its other tiles
 * move on: what was covered again must not stay in a file players may load.
 * Many small files are put together on the way. Pure.
 */
import { tileName, type TileAt } from '../tiles';
import { VIEW_FILE_TILES, type ViewFile } from './view';
import type { FogWork } from './viewTiles';

/** From here on small files are put together; a whole map of the largest size takes 43 */
const FILES_GOOD = 60;

export interface FilePlan {
  /** Stay as they are */
  rest: ViewFile[];
  /** Tiles that move from a file that goes into a new one */
  keep: TileAt[];
}

/** Files locked with a key before `oldest` go too, so that a head can let go of its old keys */
export function filePlan(files: readonly ViewFile[], { make, drop }: FogWork, oldest = 0): FilePlan {
  const changed = new Set([...make.map(({ tile }) => tile), ...drop].map(tileName));
  const going = new Set(files.filter((file) => file.key < oldest || file.tiles.some((tile) => changed.has(tileName(tile)))));
  const count = () => files.length - going.size + Math.ceil((make.length + [...going].flatMap((file) => file.tiles.filter((tile) => !changed.has(tileName(tile)))).length) / VIEW_FILE_TILES);
  if (count() > FILES_GOOD) for (const file of files) if (file.tiles.length < VIEW_FILE_TILES) going.add(file);
  return {
    rest: files.filter((file) => !going.has(file)),
    keep: [...going].flatMap((file) => file.tiles.flatMap(({ level, x, y }) => (changed.has(tileName({ level, x, y })) ? [] : [{ level, x, y }]))),
  };
}
