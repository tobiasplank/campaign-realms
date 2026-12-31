/** The small picture before a row: the picture itself, or the kind of paper of a quest or document */
import { later } from '../base/Later';
import ParchmentPicture from './ParchmentPicture';
import type { TableRow } from './rows';
import '../../styles/table.css';

const PaperMark = later(() => import('./PaperMark'));

export default function RowPicture({ row }: { row: TableRow }) {
  return <span className="realm-table-thumb">{row.paper ? <PaperMark look={row.paper.look} /> : <ParchmentPicture image={row.picture.payload.preview} fit="fill" rim={3} />}</span>;
}
