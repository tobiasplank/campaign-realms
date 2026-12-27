/** What was shown today, to look at again until the session ends (plan 07b) */
import { useState } from 'react';
import Dialog from '../base/Dialog';
import { getTranslations, type Locale } from '../../i18n';
import '../../i18n/parts/base';
import '../../i18n/parts/presentation';
import type { StagePiece } from '../../lib/presentation/piece';
import ParchmentPicture from './ParchmentPicture';
import StageView from './StageView';
import '../../styles/table.css';

export default function TodayDialog({ pieces, lang, onClose }: { pieces: readonly StagePiece[]; lang: Locale; onClose: () => void }) {
  const dictionary = getTranslations(lang);
  const t = dictionary.presentation;
  const [chosen, setChosen] = useState(pieces[0]?.id);
  const piece = pieces.find(({ id }) => id === chosen) ?? pieces[0];
  return (
    <Dialog open title={t.today} description={t.todayHint} icon="history" size="wide" closeLabel={dictionary.ui.close} onClose={onClose}>
      <div className="space-y-4">
        {piece && <StageView piece={piece} t={t} />}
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
