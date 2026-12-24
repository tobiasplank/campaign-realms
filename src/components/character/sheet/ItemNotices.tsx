/**
 * What Dungeon Masters did with a player's items (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 3 and 6): text items
 * that became real ones and the answers to requests, newest first. Only the
 * newest two show at once, so money and items stay in view. Each notice
 * stays until it is closed, for two weeks at most.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { formatPurse } from '../../campaign/currency/labels';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/itemRequests';
import '../../../i18n/parts/items';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import { copperToCoins, type HeldItem, type ItemChange } from '../../../lib/campaign/inventory';
import { answerNotices, paidCopper, type AnswerNotice } from '../../../lib/campaign/itemRequests';
import { replacedNotices } from '../../../lib/campaign/textReplace';
import { formatMessage } from '../../../lib/ui/format';
import { showUndoToast } from '../../../lib/ui/toast';
import { useClosedNotices } from './useClosedNotices';
import type { InventoryLedgerView } from '../useInventoryLedger';

/** Notices that show before "Show more" */
const FIRST_NOTICES = 2;

interface ItemNoticesProps {
  ledger: Pick<InventoryLedgerView, 'actor' | 'changes' | 'replacedAt' | 'requestEntries' | 'characterId'>;
  /** Ids of changes that did not count */
  skipped: ReadonlySet<string>;
  book: CurrencyBook;
  /** Null while the player can't see the item yet: the notice waits for its name */
  labelOf: (item: HeldItem | ItemChange) => string | null;
  dictionary: TranslationDictionary;
  lang: string;
}

interface Notice {
  id: string;
  at: string;
  icon: 'sparkles' | 'gift' | 'info';
  text: string;
  paid: string | null;
  sentence: string;
}

export default function ItemNotices({ ledger, skipped, book, labelOf, dictionary, lang }: ItemNoticesProps) {
  const t = dictionary.itemRequests;
  const { closed, close, reopen } = useClosedNotices();
  const [all, setAll] = useState(false);

  const answerText = (notice: AnswerNotice): string | null => {
    const asked = labelOf(notice.asked);
    if (!asked) return null;
    if (!notice.given) return formatMessage(t.refused, { asked });
    const name = labelOf(notice.given);
    if (!name) return null;
    const item = notice.given.quantity > 1 ? `${notice.given.quantity}× ${name}` : name;
    if (notice.outcome === 'text') return formatMessage(t.gotText, { asked, item });
    return name === asked ? formatMessage(t.got, { item }) : formatMessage(t.gotFor, { asked, item });
  };
  const notices = (): Notice[] => {
    const now = Date.now();
    const answers = answerNotices(ledger.requestEntries, ledger.characterId, skipped, now).flatMap((notice): Notice[] => {
      const text = answerText(notice);
      const paid = paidCopper(notice.coins, book);
      return text
        ? [{ id: notice.id, at: notice.at, icon: notice.given ? 'gift' : 'info', text, paid: paid > 0 ? formatPurse(copperToCoins(paid, book), book, dictionary.currencies, lang) : null, sentence: notice.sentence }]
        : [];
    });
    const replaced = (ledger.actor === 'owner' ? replacedNotices(ledger.changes, skipped, ledger.replacedAt, now) : []).flatMap((notice): Notice[] => {
      const label = labelOf({ ref: notice.ref, quantity: 1 });
      return label ? [{ id: notice.id, at: ledger.replacedAt.get(notice.id) ?? '', icon: 'sparkles', text: formatMessage(dictionary.characters.equipment.textItems.nowIs, { item: notice.name, new: label }), paid: null, sentence: '' }] : [];
    });
    return [...answers, ...replaced].sort((a, b) => b.at.localeCompare(a.at));
  };

  const open = closed ? notices().filter(({ id }) => !closed.includes(id)) : [];
  if (open.length === 0) return null;
  const more = open.length - FIRST_NOTICES;
  const hideAll = () => {
    const ids = open.map(({ id }) => id);
    close(ids);
    setAll(false);
    showUndoToast(t.noticesHidden, () => reopen(ids));
  };
  return (
    <div className="space-y-2">
      <ul className="space-y-2" aria-live="polite">
        {(all ? open : open.slice(0, FIRST_NOTICES)).map((notice) => (
          <li key={notice.id} className="realm-alert" data-tone={notice.icon === 'info' ? 'info' : 'success'}>
            <Icon name={notice.icon} className="mt-0.5 shrink-0" />
            <div className="realm-alert__message min-w-0 grow space-y-1">
              <p>{notice.text}</p>
              {notice.paid && <p className="text-2xs">{formatMessage(t.paid, { coins: notice.paid })}</p>}
              {notice.sentence && <blockquote className="break-words border-l-2 border-line-gold pl-3 text-2xs">{notice.sentence}</blockquote>}
            </div>
            <button type="button" className="realm-btn realm-btn--ghost realm-btn--sm -my-1 shrink-0" aria-label={t.closeNotice} title={t.closeNotice} onClick={() => close([notice.id])}>
              <Icon name="close" />
            </button>
          </li>
        ))}
      </ul>
      {open.length > 1 && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {more > 0 && (
            <Button variant="ghost" size="sm" icon={all ? 'chevron-up' : 'chevron-down'} aria-expanded={all} onClick={() => setAll(!all)}>
              {all ? t.fewerNotices : formatMessage(t.moreNotices, { count: more })}
            </Button>
          )}
          <Button variant="ghost" size="sm" icon="close" onClick={hideAll}>
            {t.hideNotices}
          </Button>
        </div>
      )}
    </div>
  );
}
