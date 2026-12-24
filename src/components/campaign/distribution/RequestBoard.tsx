/**
 * Players' requests for items on the tab "Distribution" (plan
 * 20261221_plan_next_stage/06_text_items.md, phase 6): oldest first, above
 * the text items. A DM role declines one here or decides it in the dialog.
 */
import { useEffect, useState } from 'react';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import { formatPurse } from '../currency/labels';
import ItemSymbol from '../../character/sheet/ItemSymbol';
import { entryImage } from '../../../lib/srd/entryImage';
import { KIND_ICONS } from '../../character/sheet/itemIcons';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/itemRequests';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import type { Identity } from '../../../lib/crypto/identity';
import { copperToCoins } from '../../../lib/campaign/inventory';
import { answerDraft, type ItemRequest } from '../../../lib/campaign/itemRequests';
import { cardKind } from '../../../lib/items/cards';
import { closedState, openItemToAll } from '../../../lib/items/exchangeItems';
import { answerRequest } from '../../../lib/items/requestBooking';
import type { ItemChange } from '../../../lib/campaign/inventory';
import type { Purse } from '../../../lib/campaign/currency';
import { formatMessage } from '../../../lib/ui/format';
import { showActionToast, showToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import type { PartyData } from '../workspace/CampaignParties';
import AnswerDialog from './AnswerDialog';
import { holderNames, type DistributionLedger } from './useDistributionLedger';
import '../../../styles/campaign.css';

interface RequestBoardProps {
  campaignId: string;
  identity: Identity;
  ledger: DistributionLedger;
  requests: readonly ItemRequest[];
  reload: () => void;
  parties: PartyData;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function RequestBoard({ campaignId, identity, ledger, requests, reload, parties, dictionary, lang }: RequestBoardProps) {
  const t = dictionary.itemRequests;
  const [deciding, setDeciding] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const busy = useDelayedFlag(working !== null);
  const nameOf = holderNames(ledger, parties, dictionary);
  const { content } = ledger.items;
  const labelOf = (item: ItemChange) => ledger.labelOf('ref' in item ? { ...item, ref: content.current(item.ref) } : item);
  const open = requests.find((request) => request.id === deciding) ?? null;

  const show = async (ref: string, item: string) => {
    try {
      await openItemToAll(campaignId, ledger.keys, identity, ledger.context, ref);
      showToast(formatMessage(dictionary.textBoard.shown, { item }));
    } catch (err) {
      console.error('[item requests] Opening the item to the players failed:', err);
      showActionToast(formatMessage(t.notOpened, { item }), { label: t.openAgain, run: () => void show(ref, item) }, 'warning');
    }
    reload();
  };

  // Withdrawn, or answered by another DM role, while the dialog was open
  const lost = deciding !== null && !open && working === null;
  useEffect(() => {
    if (!lost) return;
    setDeciding(null);
    showToast(t.problems.answered, 'warning');
  }, [lost, t]);

  const answer = async (request: ItemRequest, given: ItemChange | null, payment: Purse, sentence: string): Promise<void> => {
    if (working) return;
    setWorking(request.id);
    const holder = nameOf(request.characterId);
    try {
      const problem = await answerRequest(campaignId, ledger.keys, identity, ledger, request, answerDraft(request, given, payment, sentence));
      if (problem) {
        showToast(formatMessage(t.problems[problem], { holder }), 'warning');
        if (problem === 'answered' || problem === 'uncounted') setDeciding(null);
        return;
      }
      setDeciding(null);
      if (!given) showToast(t.declined);
      else {
        const item = labelOf(given);
        showToast(formatMessage(t.given, { holder, item }));
        // Whoever gets it must be able to read it, also after a trade
        if ('ref' in given && closedState(ledger.items, given.ref)) await show(given.ref, item);
      }
    } catch (err) {
      console.error('[item requests] Answering failed:', err);
      showToast(t.actionFailed, 'danger');
    } finally {
      setWorking(null);
      reload();
    }
  };

  if (requests.length === 0) return null;
  return (
    <section className="realm-frame realm-frame--standard space-y-4 rounded-xl border border-line-gold bg-surface p-4 sm:p-5" aria-labelledby="item-requests">
      <h3 id="item-requests" className="font-serif text-lg font-bold text-heading">
        {t.heading}
      </h3>
      <ul className="space-y-2">
        {requests.map((request) => {
          const entry = 'ref' in request.wish ? content.get('item', content.current(request.wish.ref)) : null;
          const price = entry?.data.cost ? formatPurse(copperToCoins(entry.data.cost * request.wish.quantity, ledger.book), ledger.book, dictionary.currencies, lang) : null;
          return (
            <li key={request.id} className="realm-text-item-row">
              <ItemSymbol image={entryImage(entry)} icon={'ref' in request.wish ? KIND_ICONS[cardKind(request.wish.ref, entry?.data)] : 'heart-handshake'} className="realm-text-item-icon" />
              <div className="min-w-0 grow space-y-0.5">
                <p className="break-words text-sm font-semibold text-fg">{labelOf(request.wish)}</p>
                <p className="text-2xs text-fg-secondary">{[formatMessage(t.row, { holder: nameOf(request.characterId), count: request.wish.quantity }), price].filter(Boolean).join(' · ')}</p>
                {!('ref' in request.wish) && <p className="text-2xs text-accent">{t.free}</p>}
                {request.from && <p className="break-words text-2xs text-accent">{formatMessage(t.replaces, { item: labelOf(request.from) })}</p>}
                {request.message && <blockquote className="whitespace-pre-wrap break-words border-l-2 border-line-gold pl-3 text-2xs text-fg-muted">{request.message}</blockquote>}
              </div>
              <div className="realm-text-item-actions">
                <ConfirmButton icon="close" tone="danger-hover" confirmLabel={t.declineSure} disabled={working !== null} busy={busy && working === request.id} onConfirm={() => answer(request, null, {}, '')}>
                  {t.decline}
                </ConfirmButton>
                <Button variant="secondary" size="sm" icon="check" disabled={working !== null} onClick={() => setDeciding(request.id)}>
                  {t.decide}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {open && (
        <AnswerDialog
          key={open.id}
          request={open}
          ledger={ledger}
          holder={nameOf(open.characterId)}
          labelOf={labelOf}
          busy={busy}
          working={working !== null}
          onAnswer={(given, payment, sentence) => answer(open, given, payment, sentence)}
          onClose={() => setDeciding(null)}
          dictionary={dictionary}
          lang={lang}
        />
      )}
    </section>
  );
}
