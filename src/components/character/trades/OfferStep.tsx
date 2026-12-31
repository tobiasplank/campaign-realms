/** Second step of a new offer: a trade or a gift, and what the character puts into it */
import { useContext, useState } from 'react';
import Button from '../../base/Button';
import SegmentedControl from '../../base/SegmentedControl';
import TextField from '../../base/TextField';
import { SheetPapersContext } from '../../documents/SheetPapers';
import '../../../i18n/parts/documents';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import '../../../styles/campaign.css';
import { INVENTORY_LIMITS, type HeldItem, type TransferLine } from '../../../lib/campaign/inventory';
import { isTooLarge } from '../../../lib/campaign/inventoryStore';
import { isEmptyOffer, withItemCount } from '../../../lib/campaign/offerPicker';
import type { PaperDraft } from '../../../lib/campaign/tradePapers';
import { EMPTY_LINE } from '../../../lib/campaign/trades';
import { formatMessage } from '../../../lib/ui/format';
import { showFailure, showToast } from '../../../lib/ui/toast';
import { offerText, type TradeStep } from './goods';
import OfferPicker from './OfferPicker';
import type { Target } from './TargetStep';
import TradeFoot from './TradeFoot';

type Mode = 'gift' | 'trade';

interface OfferStepProps extends TradeStep {
  target: Target;
  give: HeldItem | null;
  onBack: () => void;
  onDone: () => void;
}

export default function OfferStep({ target, give, ledger, goods, dictionary, lang, onBack, onDone }: OfferStepProps) {
  const t = dictionary.trades;
  // Party storages and NPCs the member acts for take gifts only
  const giftOnly = target.kind === 'party' || !!target.giftOnly;
  const [mode, setMode] = useState<Mode>(giftOnly || give ? 'gift' : 'trade');
  const [first] = useState<TransferLine>(() => (give ? withItemCount(EMPTY_LINE, give, 1) : EMPTY_LINE));
  const [offer, setOffer] = useState(first);
  const [reason, setReason] = useState('');
  const place = useContext(SheetPapersContext);
  const [papers, setPapers] = useState<PaperDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const withPapers = place !== null && mode === 'trade' && target.kind === 'pc';

  const send = async () => {
    setBusy(true);
    try {
      if (target.kind === 'party') {
        const arrived = await ledger.deposit(target.id, offer.coins, offer.items, reason.trim());
        if (!arrived) {
          showToast(arrived === null ? dictionary.partyStorage.depositUnclear : dictionary.partyStorage.depositedBefore, 'warning');
          return;
        }
        showToast(dictionary.partyStorage.deposited);
      } else if (mode === 'gift') {
        await ledger.offer(target.id, offer.coins, offer.items, reason.trim());
        showToast(t.sent);
      } else {
        await ledger.negotiate(target.id, offer, papers);
        showToast(t.tableOpened);
      }
      onDone();
    } catch (err) {
      console.error('[trades] Sending failed:', err);
      if (isTooLarge(err)) showToast(t.tooLarge, 'warning');
      else showFailure(err, t.failed);
    } finally {
      setBusy(false);
    }
  };

  const hint = target.kind === 'party' ? null : target.giftOnly ? t.giftOnlyHint : formatMessage(mode === 'gift' ? t.modeGiftHint : target.kind === 'npc' ? t.modeTradeNpcHint : t.modeTradeHint, { name: target.name });
  const laidDown = JSON.stringify(offer) !== JSON.stringify(first) || papers.length > 0;
  return (
    <div className="space-y-6" data-unsaved={laidDown || undefined}>
      <div className="space-y-2">
        {!giftOnly && (
          <SegmentedControl<Mode>
            className="realm-segmented--fill"
            label={t.mode}
            value={mode}
            onChange={(next) => {
              // Papers go with trades only, and what was laid down is gone with their list
              setPapers([]);
              setMode(next);
            }}
            options={[
              { value: 'trade', label: t.modeTrade },
              { value: 'gift', label: t.modeGift },
            ]}
          />
        )}
        {hint && <p className="text-xs text-fg-secondary">{hint}</p>}
      </div>
      <OfferPicker source={goods.available} value={offer} onChange={setOffer} goods={goods} papers={withPapers ? { place, laid: [], onChange: setPapers, partner: target.name } : null} dictionary={dictionary} lang={lang} />
      {place && mode === 'trade' && target.kind === 'npc' && <p className="text-xs text-fg-secondary">{dictionary.documents.trade.npcHint}</p>}
      {mode === 'gift' && <TextField label={t.reason} value={reason} onChange={setReason} maxLength={INVENTORY_LIMITS.reason} />}
      <TradeFoot>
        {(!isEmptyOffer(offer) || papers.length > 0) && <p className="basis-full text-center text-xs text-fg-secondary">{formatMessage(t.youGive, { what: offerText(goods, offer, papers.length, t, lang) })}</p>}
        <Button variant="ghost" onClick={onBack} disabled={busy}>
          {t.back}
        </Button>
        <Button variant="primary" className="mx-auto min-w-52" busy={busy} disabled={busy || (isEmptyOffer(offer) && (mode === 'gift' || papers.length === 0))} onClick={() => void send()}>
          {target.kind === 'party' ? dictionary.partyStorage.submitDeposit : mode === 'trade' ? t.putOnTable : t.submit}
        </Button>
      </TradeFoot>
    </div>
  );
}
