/** The newest of what was shown today, below the table on phones; a tap opens it, for DM roles with the way to take it out again (redesign, stage 8) */
import Button from '../base/Button';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/presentation';
import type { StagePiece } from '../../lib/presentation/piece';
import { formatMessage } from '../../lib/ui/format';
import ParchmentPicture from './ParchmentPicture';
import '../../styles/table.css';

const FIRST = 3;

interface Props {
  pieces: readonly StagePiece[];
  onOpen: (id?: string) => void;
  t: TranslationDictionary['presentation'];
}

export default function ShownToday({ pieces, onOpen, t }: Props) {
  if (pieces.length === 0) return null;
  return (
    <section className="realm-table-today">
      <div className="flex items-center justify-between gap-3">
        <h2 className="realm-table-heading">{t.today}</h2>
        {pieces.length > FIRST && (
          <Button variant="ghost" size="sm" onClick={() => onOpen()}>
            {formatMessage(t.todayAll, { count: pieces.length })}
          </Button>
        )}
      </div>
      <ul className="grid grid-cols-3 gap-3">
        {pieces.slice(0, FIRST).map((piece) => (
          <li key={piece.id} className="min-w-0">
            <button type="button" className="realm-table-gallery__open" onClick={() => onOpen(piece.id)}>
              <span className="realm-table-gallery__picture">
                <ParchmentPicture image={piece.preview} fit="fill" rim={4} />
              </span>
              <span className="mt-1 line-clamp-2 wrap-anywhere text-2xs">{piece.line ?? t.unnamed}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-fg-secondary">{t.todayHint}</p>
    </section>
  );
}
