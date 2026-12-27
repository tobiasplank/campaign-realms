/** What lies on the table, large with its line below (plan 07b); the same for DM, players and the second screen */
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/presentation';
import type { StagePiece } from '../../lib/presentation/piece';
import { formatMessage } from '../../lib/ui/format';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

export default function StageView({ piece, t }: { piece: StagePiece; t: TranslationDictionary['presentation'] }) {
  return (
    <figure className="realm-table-stage">
      <ParchmentPicture image={piece.image} label={piece.line ? formatMessage(t.pictureAltLine, { line: piece.line }) : t.pictureAlt} gone={t.pictureGone} />
      {piece.line && <figcaption>{piece.line}</figcaption>}
    </figure>
  );
}
