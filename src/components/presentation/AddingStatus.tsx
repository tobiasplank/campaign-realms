/** How far adding several pictures is, and afterwards what didn't work (plan 20261229_plan_picture_albums.md) */
import Button from '../base/Button';
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import type { Locale } from '../../i18n';
import { FILES_AT_ONCE } from '../../lib/presentation/adding';
import { formatMessage } from '../../lib/ui/format';
import type { Adding } from './useAdding';
import { counted } from './counted';
import '../../styles/table.css';

export default function AddingStatus({ adding, lang, t }: { adding: Adding; lang: Locale; t: TranslationDictionary['presentation'] }) {
  const { state } = adding;
  if (!state) return null;
  const { result, done, total } = state;
  if (!result) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-line bg-surface p-3">
        <Icon name="loader" className="animate-spin text-accent" />
        <p className="min-w-0 flex-1 text-sm text-fg" role="status">
          {formatMessage(t.gallery.adding, { done: Math.min(done + 1, total), total })}
        </p>
        <Button variant="ghost" size="sm" onClick={adding.stop}>
          {t.gallery.stop}
        </Button>
        <div className="realm-picture-space realm-picture-space--wide" aria-hidden="true">
          <span data-part="here" style={{ width: `${(done / total) * 100}%` }} />
        </div>
      </div>
    );
  }
  const { ids, failed, left, unplaced } = result;
  const wrong = failed.length + left.length + unplaced.length > 0;
  return (
    <div className={`space-y-2 rounded-lg border p-3 text-sm text-fg ${wrong ? 'border-warning-line bg-warning-surface' : 'border-line bg-surface'}`} role="status">
      <p>{counted(t.gallery.added, ids.length, lang)}</p>
      {state.cut && <p>{formatMessage(t.gallery.tooMany, { count: FILES_AT_ONCE })}</p>}
      {failed.length > 0 && (
        <>
          <p>{t.gallery.notAdded}</p>
          <ul className="list-disc space-y-1 pl-5">
            {failed.map(({ file, reason }, index) => (
              <li key={index} className="wrap-anywhere">
                {file.name} · {t.gallery.reasons[reason]}
              </li>
            ))}
          </ul>
        </>
      )}
      {left.length > 0 && <p>{counted(t.gallery.left, left.length, lang)}</p>}
      {unplaced.length > 0 && <p>{t.gallery.unplaced}</p>}
      <div className="flex flex-wrap gap-2">
        {failed.length + left.length > 0 && (
          <Button variant="secondary" size="sm" onClick={adding.again}>
            {t.gallery.again}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={adding.close}>
          {t.gallery.dismiss}
        </Button>
      </div>
    </div>
  );
}
