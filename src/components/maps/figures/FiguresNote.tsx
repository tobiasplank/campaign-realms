/** Says when figures could not be loaded or a change of a DM could not be stored (plan 20261227_plan_map_figures.md, section 5.3) */
import { useEffect } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { FiguresUnreadableError } from '../../../lib/maps/figures/step';
import type { FiguresInHand } from './useFigures';

export default function FiguresNote({ lang, figures }: { lang: Locale; figures: FiguresInHand }) {
  const t = getTranslations(lang).mapFigures;
  const { state, problem, failed, retry, discard } = figures;
  const unsaved = state === 'saving' || state === 'failed';
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);
  if (state !== 'failed' && !failed) return null;
  return (
    <div className="realm-map__notes">
      {state === 'failed' ? (
        <Alert tone="danger">
          <p>{problem instanceof FiguresUnreadableError ? t.unreadable : t.notSaved}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={retry}>
              {t.retry}
            </Button>
            <Button variant="ghost" size="sm" onClick={discard}>
              {t.discard}
            </Button>
          </div>
        </Alert>
      ) : (
        <Alert tone="warning">{t.loadFailed}</Alert>
      )}
    </div>
  );
}
