/** What a DM can do with several chosen figures at once (plan 20261227_plan_map_figures.md, section 3) */
import Button from '../../base/Button';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapFigures';
import { formatMessage } from '../../../lib/ui/format';
import type { FiguresInHand } from './useFigures';

export default function FigureChosen({ lang, figures, onDone }: { lang: Locale; figures: FiguresInHand; onDone: () => void }) {
  const t = getTranslations(lang).mapFigures.chosen;
  const keys = [...figures.chosen];
  const kept = figures.tokens.filter(({ key }) => figures.chosen.has(key)).every((token) => token.kept);
  return (
    <div className="realm-figures__bar realm-map-panel">
      <p className="text-sm text-fg" role="status">
        {keys.length === 0 ? t.none : keys.length === 1 ? t.one : formatMessage(t.count, { count: keys.length })}
      </p>
      {keys.length > 0 && (
        <>
          <Button size="sm" icon={kept ? 'eye' : 'eye-off'} onClick={() => figures.keep(keys, !kept)}>
            {kept ? t.show : t.keep}
          </Button>
          <Button size="sm" icon="trash" tone="danger-hover" onClick={() => figures.drop(keys)}>
            {t.drop}
          </Button>
        </>
      )}
      <Button size="sm" variant="ghost" onClick={onDone}>
        {t.done}
      </Button>
    </div>
  );
}
