/** What lies on the table, large (plan 07b): a picture with its line below, or the paper of a quest or document; the same for DM, players and the second screen */
import { later } from '../base/Later';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/presentation';
import type { Shown, StagePiece } from '../../lib/presentation/piece';
import { formatMessage } from '../../lib/ui/format';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

const PaperStage = later(() => import('./PaperStage'));

/** What everyone sees, in words */
export function shownWords(piece: Shown, lang: Locale): string {
  const t = getTranslations(lang).presentation;
  if (piece.type === 'picture') return piece.line ? formatMessage(t.pictureAltLine, { line: piece.line }) : t.pictureAlt;
  if (!piece.writing) return piece.cover ? formatMessage(t.paper.sealedNamed, { cover: piece.cover }) : t.paper.sealed;
  const name = formatMessage(piece.source === 'quest' ? t.paper.quest : t.paper.document, { title: piece.writing.title });
  return piece.count > 1 ? `${name}, ${formatMessage(t.paper.page, { page: piece.page + 1, count: piece.count })}` : name;
}

export default function StageView({ piece, lang, full }: { piece: Shown; lang: Locale; full?: boolean }) {
  // Another paper or page is measured and read from its beginning
  if (piece.type === 'paper') return <PaperStage key={`${piece.id}|${piece.page}`} piece={piece} lang={lang} full={full} />;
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
