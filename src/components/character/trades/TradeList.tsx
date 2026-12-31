/** Open gifts and negotiations of a character: in the inventory and at the start of the window */
import { useState } from 'react';
import { AcceptButton, NameHint } from '../../campaign/workspace/AcceptButton';
import HolderFace from '../../campaign/shared/HolderFace';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import PictureRow from '../../base/PictureRow';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/trades';
import { AlreadyDecidedError } from '../../../lib/campaign/alreadyDecided';
import { isEmptyOffer } from '../../../lib/campaign/offerPicker';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import type { TradeGoods } from './goods';
import type { InventoryLedgerView, Negotiation, OpenTrade } from '../useInventoryLedger';

interface TradeListProps {
  ledger: InventoryLedgerView;
  goods: Pick<TradeGoods, 'lineText' | 'arrivesLoose'>;
  dictionary: TranslationDictionary;
  onOpen: (tradeId: string) => void;
  /** Between other parts of the inventory: nothing at all where nothing is open */
  inline?: boolean;
}

export default function TradeList({ ledger, goods, dictionary, onOpen, inline = false }: TradeListProps) {
  const t = dictionary.trades;
  const [deciding, setDeciding] = useState<string | null>(null);
  const decide = async (distributionId: string, decision: 'applied' | 'declined' | 'withdrawn', done: string) => {
    setDeciding(`${decision}:${distributionId}`);
    try {
      if (await ledger.decideTrade(distributionId, decision)) showToast(done);
    } catch (err) {
      if (err instanceof AlreadyDecidedError) {
        showToast(dictionary.ui.alreadyDecided, 'info');
        return;
      }
      console.error('[trades] Deciding an offer failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setDeciding(null);
    }
  };
  const nameOf = (name: string) => name || t.unknownCharacter;
  const face = (id: string) => <HolderFace holder={id} picture={ledger.faces.get(id)} />;
  const heading = (text: string) => (inline ? <h4 className="font-serif text-lg font-semibold text-heading">{text}</h4> : <h3 className="font-serif text-xl font-semibold text-heading">{text}</h3>);

  /** A gift gives; an older offer may ask for something in return */
  const words = (trade: OpenTrade): { title: string; things: string; loose: boolean } => {
    const { lineText, arrivesLoose } = goods;
    const partner = nameOf(trade.partnerName);
    if (isEmptyOffer(trade.gives) || isEmptyOffer(trade.gets)) {
      const gift = trade.outgoing !== isEmptyOffer(trade.gives);
      if (gift) return { title: formatMessage(trade.outgoing ? t.giftTo : t.giftFrom, { name: partner }), things: lineText(trade.outgoing ? trade.gives : trade.gets), loose: arrivesLoose(trade.outgoing ? trade.gives : trade.gets) };
    }
    return { title: formatMessage(trade.outgoing ? t.outgoing : t.incoming, { character: partner }), things: formatMessage(t.bothWays, { gets: lineText(trade.gets), gives: lineText(trade.gives) }), loose: arrivesLoose(trade.gives) || arrivesLoose(trade.gets) };
  };

  if (ledger.trades.length === 0 && ledger.negotiations.length === 0) return inline ? null : <p className="py-6 text-center text-sm text-fg-secondary">{t.none}</p>;
  return (
    <div className="space-y-6">
      {ledger.negotiations.length > 0 && (
        <section className="space-y-2">
          {heading(t.negotiations)}
          <ul className="realm-surface realm-list-rule realm-picture-rows">
            {ledger.negotiations.map((item) => (
              <PictureRow
                key={item.trade.id}
                id={item.trade.id}
                picture={face(item.partnerId)}
                name={nameOf(item.partnerName)}
                detail={<span className={item.waitingForMe ? 'font-semibold text-gold' : undefined}>{negotiationState(item, dictionary)}</span>}
                onOpen={() => onOpen(item.trade.id)}
                end={<Icon name="chevron-right" className="shrink-0 text-fg-secondary" />}
              />
            ))}
          </ul>
        </section>
      )}
      {ledger.trades.length > 0 && (
        <section className="space-y-2">
          {heading(t.gifts)}
          <ul className="realm-surface realm-list-rule px-3">
            {ledger.trades.map((trade) => {
              const key = trade.distributionId;
              const { title, things, loose } = words(trade);
              const busy = (decision: string) => deciding === `${decision}:${key}`;
              return (
                <li key={key} data-row={key} className="flex flex-wrap items-center justify-end gap-x-3.5 py-3">
                  <div className="flex min-w-0 flex-1 basis-64 items-start gap-3.5">
                    {face(trade.partnerId)}
                    <div className="min-w-0 flex-1">
                      <p className="realm-picture-rows__name">{title}</p>
                      <p className="break-words text-xs text-fg-secondary">{things}</p>
                      {loose && <p className="text-2xs text-fg-muted">{t.arriveLoose}</p>}
                      {trade.reason && <p className="break-words text-2xs text-fg-muted">{trade.reason}</p>}
                      {trade.outgoing ? <p className="text-2xs text-fg-muted">{t.waiting}</p> : <NameHint state={trade.partnerState} dictionary={dictionary} />}
                    </div>
                  </div>
                  <div className="-mr-2 flex flex-wrap justify-end gap-x-1">
                    {trade.outgoing ? (
                      <Button size="sm" variant="ghost" busy={busy('withdrawn')} disabled={deciding !== null} onClick={() => void decide(key, 'withdrawn', t.withdrawn)}>
                        {t.withdraw}
                      </Button>
                    ) : (
                      <>
                        <ConfirmButton size="sm" variant="danger" confirmLabel={t.declineConfirm} busy={busy('declined')} disabled={deciding !== null} onConfirm={() => decide(key, 'declined', t.declined)}>
                          {t.decline}
                        </ConfirmButton>
                        <AcceptButton variant="ghost" state={trade.partnerState} label={t.accept} busy={busy('applied')} disabled={deciding !== null} onAccept={() => void decide(key, 'applied', t.accepted)} dictionary={dictionary} />
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

function negotiationState(item: Negotiation, dictionary: TranslationDictionary): string {
  const t = dictionary.trades;
  const partner = { name: item.partnerName || t.unknownCharacter };
  if (item.myConfirmed && !item.theirConfirmed) return formatMessage(t.stateYouConfirmed, partner);
  if (item.theirConfirmed && !item.myConfirmed) return t.stateTheyConfirmed;
  return item.waitingForMe ? t.stateYourTurn : formatMessage(t.stateTheirTurn, partner);
}
