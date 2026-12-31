/**
 * The window of a character's gifts and trades (inventory tab, redesign step
 * 19): open offers and negotiations, a new offer in two steps (who, then
 * what) and the table where both sides see each other's offer live and
 * confirm. A gift waits for the other side to accept; a trade needs a
 * counter-offer and both confirmations. For an NPC the member it is assigned
 * to or a DM role answers.
 */
import { useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/trades';
import type { HeldItem } from '../../../lib/campaign/inventory';
import { lineKey } from '../../../lib/campaign/offerPicker';
import { formatMessage } from '../../../lib/ui/format';
import type { InventoryLedgerView } from '../useInventoryLedger';
import type { TradeGoods } from './goods';
import OfferStep from './OfferStep';
import TargetStep, { type Target } from './TargetStep';
import TradeFoot, { TradeFootContext } from './TradeFoot';
import TradeList from './TradeList';
import TradeTable from './TradeTable';

type View = { kind: 'list' } | { kind: 'target' } | { kind: 'offer'; target: Target } | { kind: 'table'; tradeId: string; partner: string; done?: true };

interface TradeDialogProps {
  onClose: () => void;
  ledger: InventoryLedgerView;
  goods: TradeGoods;
  dictionary: TranslationDictionary;
  lang: string;
  /** Opens a negotiation directly (e.g. from the trades section) */
  initialTrade?: string | null;
  /** Starts with choosing who to trade with or give to, instead of the list */
  startNew?: boolean;
  /** Already in a new offer, as a gift ("Give away" on an item) */
  give?: HeldItem | null;
}

export default function TradeDialog({ onClose, ledger, goods, dictionary, lang, initialTrade = null, startNew = false, give = null }: TradeDialogProps) {
  const t = dictionary.trades;
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const table = (tradeId: string): View => ({ kind: 'table', tradeId, partner: ledger.negotiations.find((item) => item.trade.id === tradeId)?.partnerName || t.unknownCharacter });
  const [view, setView] = useState<View>(() => (initialTrade ? table(initialTrade) : startNew ? { kind: 'target' } : { kind: 'list' }));
  const title =
    view.kind === 'target'
      ? t.chooseTarget
      : view.kind === 'offer'
        ? formatMessage(t.offerTo, { name: view.target.name })
        : view.kind === 'table'
          ? view.done
            ? t.doneTitle
            : formatMessage(t.tableTitle, { name: view.partner })
          : t.dialogTitle;
  const step = { ledger, goods, dictionary, lang };

  return (
    <Dialog open unsaved={false} onClose={onClose} title={title} closeLabel={dictionary.ui.close} size="lg" footer={<div ref={setFoot} className="contents" />}>
      <TradeFootContext value={foot}>
        {view.kind === 'list' && (
          <>
            <TradeList ledger={ledger} goods={goods} dictionary={dictionary} onOpen={(tradeId) => setView(table(tradeId))} />
            <TradeFoot>
              <Button variant="primary" className="mx-auto min-w-60" onClick={() => setView({ kind: 'target' })} disabled={ledger.partners.length === 0 && ledger.parties.length === 0}>
                {t.newOffer}
              </Button>
            </TradeFoot>
          </>
        )}
        {view.kind === 'target' && <TargetStep ledger={ledger} dictionary={dictionary} onBack={() => setView({ kind: 'list' })} onPick={(target) => setView({ kind: 'offer', target })} />}
        {view.kind === 'offer' && (
          <OfferStep {...step} target={view.target} give={give && (goods.available.items.find((item) => lineKey(item) === lineKey(give)) ?? null)} onBack={() => setView({ kind: 'target' })} onDone={() => setView({ kind: 'list' })} />
        )}
        {view.kind === 'table' && <TradeTable key={view.tradeId} {...step} tradeId={view.tradeId} onSettled={() => setView({ ...view, done: true })} onBack={() => setView({ kind: 'list' })} onClose={onClose} />}
      </TradeFootContext>
    </Dialog>
  );
}
