/**
 * Tells the player what became of a request for an item (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 6): what came, what was
 * paid and what the Dungeon Master wrote. Each notice stays until it is
 * closed, for two weeks at most.
 */
import Icon from '../../base/Icon';
import { formatPurse } from '../../campaign/currency/labels';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/itemRequests';
import '../../../i18n/parts/items';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import { copperToCoins, type HeldItem, type ItemChange } from '../../../lib/campaign/inventory';
import type { OpenedEntry } from '../../../lib/campaign/inventoryStore';
import { answerNotices, paidCopper, type AnswerNotice } from '../../../lib/campaign/itemRequests';
import { formatMessage } from '../../../lib/ui/format';
import { useClosedNotices } from './useClosedNotices';

interface AnswerNoticesProps {
  entries: readonly OpenedEntry[];
  characterId: string;
  /** Ids of changes that did not count */
  skipped: ReadonlySet<string>;
  book: CurrencyBook;
  /** Null while the player can't see the item yet: the notice waits for its name */
  labelOf: (item: HeldItem | ItemChange) => string | null;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function AnswerNotices({ entries, characterId, skipped, book, labelOf, dictionary, lang }: AnswerNoticesProps) {
  const t = dictionary.itemRequests;
  const { closed, close } = useClosedNotices();
  const textOf = (notice: AnswerNotice): string | null => {
    const asked = labelOf(notice.asked);
    if (!asked) return null;
    if (!notice.given) return formatMessage(t.refused, { asked });
    const name = labelOf(notice.given);
    if (!name) return null;
    const item = notice.given.quantity > 1 ? `${notice.given.quantity}× ${name}` : name;
    if (notice.outcome === 'text') return formatMessage(t.gotText, { asked, item });
    return name === asked ? formatMessage(t.got, { item }) : formatMessage(t.gotFor, { asked, item });
  };
  const shown = closed
    ? answerNotices(entries, characterId, skipped, Date.now()).flatMap((notice) => {
        const text = closed.includes(notice.id) ? null : textOf(notice);
        return text ? [{ notice, text }] : [];
      })
    : [];
  if (shown.length === 0) return null;
  return (
    <div className="space-y-2" aria-live="polite">
      {shown.map(({ notice, text }) => {
        const paid = paidCopper(notice.coins, book);
        return (
          <div key={notice.id} className="realm-alert" data-tone={notice.given ? 'success' : 'info'}>
            <Icon name={notice.given ? 'gift' : 'info'} className="mt-0.5 shrink-0" />
            <div className="realm-alert__message min-w-0 grow space-y-1">
              <p>{text}</p>
              {paid > 0 && <p className="text-2xs">{formatMessage(t.paid, { coins: formatPurse(copperToCoins(paid, book), book, dictionary.currencies, lang) })}</p>}
              {notice.sentence && <blockquote className="break-words border-l-2 border-line-gold pl-3 text-2xs">{notice.sentence}</blockquote>}
            </div>
            <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm -my-1 shrink-0" aria-label={t.closeNotice} title={t.closeNotice} onClick={() => close(notice.id)}>
              <Icon name="close" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
