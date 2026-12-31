/** What was shown today, to look at again until the session ends (plan 07b) */
import { useEffect, useState } from 'react';
import Button from '../base/Button';
import Dialog from '../base/Dialog';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import type { StagePiece } from '../../lib/presentation/piece';
import ParchmentPicture from './ParchmentPicture';
import type { Opened } from '../../lib/presentation/store';
import StageView from './StageView';
import { useActions } from './useActions';
import '../../styles/table.css';

interface Props {
  pieces: readonly StagePiece[];
  /** The one to begin with */
  first?: string;
  lang: Locale;
  onClose: () => void;
  /** DM roles may take a picture out again; `shownId` lies on the table */
  dm: { context: Opened; shownId: string | null; reload: () => Promise<void> } | null;
}

export default function TodayDialog({ pieces, first, lang, onClose, dm }: Props) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const [chosen, setChosen] = useState(first ?? pieces[0]?.id);
  const piece = pieces.find(({ id }) => id === chosen) ?? pieces[0];
  // The DM took the last one out, or the session ended: an empty dialog would come back with the next picture
  const empty = pieces.length === 0;
  useEffect(() => {
    if (empty) onClose();
  }, [empty, onClose]);
  if (empty) return null;
  return (
    <Dialog open title={t.today} description={t.todayHint} size="wide" closeLabel={dictionary.ui.close} onClose={onClose}>
      <div className="space-y-4">
        {piece && <StageView piece={piece} lang={lang} />}
        {piece && dm && <Unshow {...dm} piece={piece} t={t} />}
        {pieces.length > 1 && (
          <ul className="flex flex-wrap justify-center gap-2">
            {pieces.map((entry) => (
              <li key={entry.id}>
                <button type="button" className="realm-table-thumb" aria-label={entry.line ?? t.unnamed} title={entry.line ?? t.unnamed} aria-pressed={entry.id === piece?.id} onClick={() => setChosen(entry.id)}>
                  <ParchmentPicture image={entry.preview} fit="fill" rim={3} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

type Texts = ReturnType<typeof getTranslations>['presentation'];

/** Shown by mistake: nobody finds it here afterwards. It stays among the DM's pictures, so nothing asks first. */
function Unshow({ context, shownId, reload, piece, t }: NonNullable<Props['dm']> & { piece: StagePiece; t: Texts }) {
  const actions = useActions(context, [], t, reload);
  return (
    <div className="flex flex-col items-center gap-1 text-center">
      <Button variant="ghost" icon="eye-off" busy={actions.busy === piece.id} disabled={actions.busy !== null} onClick={() => void actions.unshow(piece.id)}>
        {piece.id === shownId ? t.unshowOnTable : t.unshow}
      </Button>
      <p className="text-xs text-fg-secondary">{t.unshowHint}</p>
    </div>
  );
}
