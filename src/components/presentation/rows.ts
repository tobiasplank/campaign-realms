/** What can be put on the table, as a row beside it and in the choice: a picture of the albums, a quest or a document (plan 07b) */
import type { TranslationDictionary } from '../../i18n/en';
import { titleOf } from '../../lib/presentation/albums';
import type { OpenPicture } from '../../lib/presentation/store';
import type { PresentPaper } from './loadPapers';

export interface PictureRow {
  id: string;
  picture: OpenPicture;
  paper?: undefined;
}

export interface PaperRow {
  id: string;
  paper: PresentPaper;
  picture?: undefined;
}

export type TableRow = PictureRow | PaperRow;

export const pictureRow = (picture: OpenPicture): PictureRow => ({ id: picture.id, picture });
export const paperRow = (paper: PresentPaper): PaperRow => ({ id: paper.id, paper });

export const nameOfRow = (row: TableRow, t: TranslationDictionary['presentation']): string => (row.paper ? row.paper.title : (titleOf(row.picture.payload) ?? t.unnamed));
