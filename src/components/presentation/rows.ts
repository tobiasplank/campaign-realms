/** What can be put on the table, as a row beside it and in the choice: a picture of the albums, a quest, a document or a map (plan 07b) */
import type { TranslationDictionary } from '../../i18n/en';
import { titleOf } from '../../lib/presentation/albums';
import type { OpenPicture } from '../../lib/presentation/store';
import type { PresentMap } from './loadMapRows';
import type { PresentPaper } from './loadPapers';

export interface PictureRow {
  id: string;
  picture: OpenPicture;
  paper?: undefined;
  map?: undefined;
}

export interface PaperRow {
  id: string;
  paper: PresentPaper;
  picture?: undefined;
  map?: undefined;
}

export interface MapRow {
  id: string;
  map: PresentMap;
  picture?: undefined;
  paper?: undefined;
}

export type TableRow = PictureRow | PaperRow | MapRow;

export const pictureRow = (picture: OpenPicture): PictureRow => ({ id: picture.id, picture });
export const paperRow = (paper: PresentPaper): PaperRow => ({ id: paper.id, paper });
export const mapRow = (map: PresentMap): MapRow => ({ id: map.id, map });

export const nameOfRow = (row: TableRow, t: TranslationDictionary['presentation']): string => (row.picture ? (titleOf(row.picture.payload) ?? t.unnamed) : (row.paper ?? row.map).title);
export const detailOfRow = (row: TableRow): string | undefined => (row.paper ?? row.map)?.detail;
