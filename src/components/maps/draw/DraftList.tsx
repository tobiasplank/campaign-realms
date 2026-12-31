/** Drawings without a finished map in the overview of DM roles (plan 20261224_plan_map_drawing.md, section 5). */
import type { ReactNode } from 'react';
import ActionMenu from '../../base/ActionMenu';
import { useConfirmation } from '../../base/ConfirmBar';
import Icon from '../../base/Icon';
import { getTranslations, type Locale } from '../../../i18n';
import '../../../i18n/parts/mapDrawing';
import { deleteDrawing, type DraftDrawing } from '../../../lib/maps/drawing/drawings';
import { hasWords } from '../../../lib/maps/overview';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/maps.css';

interface DraftListProps {
  lang: Locale;
  campaignId: string;
  drafts: readonly DraftDrawing[];
  /** What the search of the overview looks for */
  query: string;
  /** Stands here when the search finds neither a map nor a draft */
  none: ReactNode;
  /** The key of the DM roles is missing: nothing opens, and what can't be read may be fine, so it can't be deleted */
  keyless: boolean;
  onOpen: (id: string) => void;
  onDeleted: () => void;
}

export default function DraftList({ lang, campaignId, drafts, query, none, keyless, onOpen, onDeleted }: DraftListProps) {
  const { drafts: t, setUp } = getTranslations(lang).mapDrawing;
  const { ask, bar } = useConfirmation(setUp.cancel);
  const remove = async (id: string, title: string) => {
    try {
      await deleteDrawing(campaignId, id);
      showToast(formatMessage(t.removed, { title }), 'success');
    } catch (err) {
      console.error('[maps] Deleting a drawing failed:', err instanceof Error ? err.name : 'unknown');
      showToast(t.removeFailed, 'danger');
    }
    onDeleted();
  };
  const unread = keyless ? t.keyless : t.unread;
  const found = drafts.filter(({ title }) => hasWords(title ?? unread, query, lang));
  if (found.length === 0) return none;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="font-serif text-xl font-medium text-heading">{t.title}</h2>
        <p className="text-xs text-fg-secondary">{t.text}</p>
      </div>
      <ul className="realm-surface realm-list-rule max-w-3xl px-4">
        {found.map(({ id, title }) => {
          const name = title ?? unread;
          return (
            <li key={id} className="space-y-2 py-2">
              <div className="flex items-center gap-1">
                <button type="button" className="realm-map-draft" data-draft={id} disabled={title === null} aria-label={formatMessage(t.open, { title: name })} onClick={() => onOpen(id)}>
                  <Icon name="pencil" className="shrink-0 text-fg-secondary" />
                  <span className="min-w-0 flex-1 wrap-anywhere font-semibold text-fg">{name}</span>
                  {title !== null && <span className="shrink-0 font-semibold text-accent">{t.goOn}</span>}
                </button>
                {!(keyless && title === null) && <ActionMenu label={formatMessage(t.menu, { title: name })} items={[{ id: 'remove', label: t.remove, icon: 'trash', tone: 'danger', onSelect: () => ask({ key: id, text: formatMessage(t.removeText, { title: name }), label: t.removeConfirm, run: () => remove(id, name) }) }]} />}
              </div>
              {bar(id)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
