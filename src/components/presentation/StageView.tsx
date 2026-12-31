/** What lies on the table, large (plan 07b): a picture with its line below, the paper of a quest or document, or a map; the same for DM, players and the second screen */
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/presentation';
import type { MapPart } from '../../lib/presentation/mapPiece';
import type { Shown, StagePiece } from '../../lib/presentation/piece';
import { formatMessage } from '../../lib/ui/format';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

const PaperStage = later(() => import('./PaperStage'));
const MapStage = later(() => import('./MapStage'));

/** What everyone sees, in words */
export function shownWords(piece: Shown, lang: Locale): string {
  const t = getTranslations(lang).presentation;
  if (piece.type === 'picture') return piece.line ? formatMessage(t.pictureAltLine, { line: piece.line }) : t.pictureAlt;
  if (piece.type === 'map') return piece.title ? formatMessage(t.map.named, { title: piece.title }) : t.map.unnamed;
  if (!piece.writing) return piece.cover ? formatMessage(t.paper.sealedNamed, { cover: piece.cover }) : t.paper.sealed;
  const name = formatMessage(piece.source === 'quest' ? t.paper.quest : t.paper.document, { title: piece.writing.title });
  return piece.count > 1 ? `${name}, ${formatMessage(t.paper.page, { page: piece.page + 1, count: piece.count })}` : name;
}

interface Props {
  piece: Shown;
  lang: Locale;
  full?: boolean;
  /** Nobody touches it (second screen) */
  still?: boolean;
  /** The DM chose the part of a map everyone looks at */
  onAim?: (part: MapPart | undefined) => void;
}

export default function StageView({ piece, lang, full, still, onAim }: Props) {
  // Another paper or page is measured and read from its beginning
  if (piece.type === 'paper') return <PaperStage key={`${piece.id}|${piece.page}`} piece={piece} lang={lang} full={full} />;
  if (piece.type === 'map') return <MapStage key={`${piece.id}|${piece.at}`} piece={piece} lang={lang} full={full} still={still} onAim={onAim} />;
  return <Picture piece={piece} lang={lang} />;
}

function Picture({ piece, lang }: { piece: StagePiece; lang: Locale }) {
  return (
    <figure className="realm-table-stage">
      <ParchmentPicture image={piece.image} label={shownWords(piece, lang)} gone={getTranslations(lang).presentation.pictureGone} />
      {piece.line && <figcaption>{piece.line}</figcaption>}
    </figure>
  );
}
