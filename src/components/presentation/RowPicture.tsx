/** The small picture before a row: the picture itself, the kind of paper of a quest or document, or a small map */
import { later } from '../base/Later';
import ParchmentPicture from './ParchmentPicture';
import type { TableRow } from './rows';
import '../../styles/table.css';

const PaperMark = later(() => import('./PaperMark'));
const MapPreview = later(() => import('../maps/MapPreview'));

export default function RowPicture({ row }: { row: TableRow }) {
  return <span className="realm-table-thumb">{row.paper ? <PaperMark look={row.paper.look} /> : row.map ? <MapPreview scene={row.map.scene} rim={3} /> : <ParchmentPicture image={row.picture.payload.preview} fit="fill" rim={3} />}</span>;
}
