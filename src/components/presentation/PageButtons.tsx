/** Turning the pages of a paper: in the choice, and beside the table for everyone who watches */
import Icon from '../base/Icon';
import type { TranslationDictionary } from '../../i18n/en';
import { formatMessage } from '../../lib/ui/format';
import '../../styles/table.css';

export default function PageButtons({ page, count, t, onTurn }: { page: number; count: number; t: TranslationDictionary['presentation']; onTurn: (page: number) => void }) {
  if (count < 2) return null;
  // Never disabled: they would lose the focus, and turning goes on with the same key
  const turn = (to: number) => {
    if (to >= 0 && to < count) onTurn(to);
  };
  return (
    <span className="realm-table-pages justify-self-center">
      <button type="button" className="realm-btn realm-btn--icon" aria-label={t.paper.previous} aria-disabled={page === 0 || undefined} onClick={() => turn(page - 1)}>
        <Icon name="chevron-left" />
      </button>
      <span aria-live="polite">{formatMessage(t.paper.page, { page: page + 1, count })}</span>
      <button type="button" className="realm-btn realm-btn--icon" aria-label={t.paper.next} aria-disabled={page === count - 1 || undefined} onClick={() => turn(page + 1)}>
        <Icon name="chevron-right" />
      </button>
    </span>
  );
}
