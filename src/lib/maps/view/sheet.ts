/** The pictures of the parchment a map lies on (`drawSheet`), loaded once for a page (plan 09, building plan 3) */
import type { SheetPictures } from './draw';

let pictures: Promise<SheetPictures> | null = null;

export function sheetPictures(): Promise<SheetPictures> {
  if (!pictures) {
    const [parchment, edge] = ['parchment', 'edge'].map((name) => Object.assign(new Image(), { src: `/maps/${name}.webp` }));
    pictures = Promise.all([parchment.decode(), edge.decode()]).then(() => ({ parchment, edge }));
    // Asked again by the next map
    pictures.catch(() => (pictures = null));
  }
  return pictures;
}
