/**
 * The table of a negotiation (redesign step 19): what both sides give, who
 * confirmed, and the own offer to change. Once both confirmed and the trade
 * is stored, the things fly to the other side (step 19, "Tauschen") and the
 * window says what now belongs to the character.
 */
import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AcceptButton, NameHint } from '../../campaign/workspace/AcceptButton';
import CoinMark from '../../campaign/currency/CoinMark';
import { coinMetal, purseLines } from '../../campaign/currency/labels';
import HolderFace from '../../campaign/shared/HolderFace';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import PictureRow from '../../base/PictureRow';
import { SheetPapersContext } from '../../documents/SheetPapers';
import { later } from '../../base/Later';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/documents';
import '../../../i18n/parts/items';
import '../../../i18n/parts/trades';
import type { Holdings, TransferLine } from '../../../lib/campaign/inventory';
import { lackingIn } from '../../../lib/campaign/shareHoldings';
import { isTooLarge } from '../../../lib/campaign/inventoryStore';
import { mayAccept } from '../../../lib/campaign/nameState';
import { cappedOffer, isEmptyOffer, lineKey } from '../../../lib/campaign/offerPicker';
import type { PaperDraft, TablePaper } from '../../../lib/campaign/tradePapers';
import { fly, FLIGHT_GAP_MS, pulse } from '../../../lib/ui/fly';
import { formatMessage } from '../../../lib/ui/format';
import { reducedMotion } from '../../../lib/ui/motion';
import { showFailure, showToast } from '../../../lib/ui/toast';
import { offerText, type TradeStep } from './goods';
import OfferPicker from './OfferPicker';
import PaperLine from './PaperLine';
import TradeFoot from './TradeFoot';

const TradePapers = later(() => import('./TradePapers'), { spinner: true });

/** After the last check, before the things set off */
const CHECK_MS = 500;
/** So many things of each side fly; more would only be a swarm */
const FLYING = 4;

/** Not scrolled away or below the buttons: only what one sees sets off */
function inSight(thing: Element): boolean {
  const { left, top, width, height } = thing.getBoundingClientRect();
  return thing.contains(document.elementFromPoint(left + width / 2, top + height / 2));
}

interface TradeTableProps extends TradeStep {
  tradeId: string;
  /** Both confirmed and everything has arrived */
  onSettled: () => void;
  onBack: () => void;
  onClose: () => void;
}

export default function TradeTable({ tradeId, ledger, goods, dictionary, lang, onSettled, onBack, onClose }: TradeTableProps) {
  const t = dictionary.trades;
  const { available, held } = goods;
  const open = ledger.negotiations.find((item) => item.trade.id === tradeId) ?? null;
  // The table as it was last seen: a trade that took place is no negotiation any more
  const [last, setLast] = useState(open);
  useEffect(() => {
    if (open) setLast(open);
  }, [open]);
  const [completed, setCompleted] = useState(false);
  const settled = completed || (!open && last !== null && ledger.settled.has(last.trade.distributionId));
  const [phase, setPhase] = useState<'table' | 'flying' | 'done'>('table');
  const view = useRef<HTMLDivElement>(null);
  const finish = () => {
    setPhase('done');
    onSettled();
  };
  const arrive = useRef(finish);
  arrive.current = finish;
  useEffect(() => {
    if (!settled) return;
    if (reducedMotion()) {
      arrive.current();
      return;
    }
    setPhase('flying');
    let active = true;
    const side = (name: string) => view.current?.querySelector(`[data-side="${name}"]`);
    const cross = (from: string, to: string) =>
      [...(side(from)?.querySelectorAll('[data-thing]') ?? [])].filter(inSight).slice(0, FLYING).map((thing, index) => fly(thing, side(to)?.querySelector('[data-face]') ?? null, { delay: index * FLIGHT_GAP_MS }));
    const timer = window.setTimeout(() => void Promise.all([...cross('mine', 'theirs'), ...cross('theirs', 'mine')]).then(() => active && arrive.current()), CHECK_MS);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [settled]);

  const [editing, setEditing] = useState<TransferLine | null>(null);
  const place = useContext(SheetPapersContext);
  // Undefined while nobody touched them: what lies there stays
  const [papers, setPapers] = useState<PaperDraft[] | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const negotiation = open ?? (settled ? last : null);
  // The own offer is set aside already: the picker may use it again
  const source = useMemo<Holdings>(() => {
    const mine = negotiation?.mine;
    if (!mine) return available;
    const coins = { ...available.coins };
    for (const [key, count] of Object.entries(mine.coins)) coins[key] = (coins[key] ?? 0) + count;
    const items = available.items.map((item) => ({ ...item }));
    for (const entry of mine.items) {
      const same = items.find((item) => lineKey(item) === lineKey(entry));
      if (same) same.quantity += entry.quantity;
      else items.push({ ...entry });
    }
    // Something of it may be gone since then: no more than the character holds
    return cappedOffer({ coins, items }, held);
  }, [available, held, negotiation?.mine]);

  if (!negotiation) {
    return (
      <>
        <p className="py-6 text-center text-sm text-fg-secondary">{t.tableGone}</p>
        <TradeFoot>
          <Button variant="ghost" className="mr-auto" onClick={onBack}>
            {t.back}
          </Button>
        </TradeFoot>
      </>
    );
  }
  const partner = negotiation.partnerName || t.unknownCharacter;
  const { mine, theirs, myPapers, theirPapers } = negotiation;
  const myConfirmed = settled || negotiation.myConfirmed;
  const theirConfirmed = settled || negotiation.theirConfirmed;

  /** Coins, items and papers of one side; `source` says how many of each the character has */
  const things = (line: TransferLine, laid: ReactNode, from?: Holdings, end?: ReactNode) => (
    <>
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {purseLines(line.coins, goods.book).map(({ key, count, currency, coin }) => (
          <PictureRow
            key={key}
            picture={
              <span data-thing>
                <CoinMark coin={coin} />
              </span>
            }
            name={formatMessage(t.amount, { count: count.toLocaleString(lang), what: currency && coin ? coinMetal(currency, coin, dictionary.currencies) : dictionary.currencies.unknownCoin })}
            detail={from && formatMessage(t.ofYours, { count: (from.coins[key] ?? 0).toLocaleString(lang) })}
            end={end}
          />
        ))}
        {line.items.map((item) => {
          const held = from?.items.find((entry) => lineKey(entry) === lineKey(item))?.quantity ?? 0;
          const name = goods.labelOf(item);
          return (
            <PictureRow
              key={lineKey(item)}
              picture={<span data-thing>{goods.pictureOf(item)}</span>}
              name={item.quantity === 1 ? name : formatMessage(t.pieces, { count: item.quantity.toLocaleString(lang), what: name })}
              detail={[held > item.quantity && formatMessage(t.ofYours, { count: held.toLocaleString(lang) }), goods.detailOf(item)].filter(Boolean).join(' · ')}
              end={end}
            />
          );
        })}
        {laid}
      </ul>
      {goods.arrivesLoose(line) && (
        <p className="flex items-start gap-2 text-xs text-fg-secondary">
          <Icon name="info" className="mt-0.5 shrink-0" />
          {t.arriveLoose}
        </p>
      )}
    </>
  );
  const paperLines = (laid: readonly TablePaper[]) => laid.map((paper) => <PaperLine key={paper.id} look={paper.look} gone={paper.gone} dictionary={dictionary} />);

  if (phase === 'done') {
    return (
      <div className="space-y-4">
        <p className="text-sm text-fg">{formatMessage(t.doneText, { name: partner })}</p>
        {theirs && things(theirs, paperLines(theirPapers), undefined, <Icon name="check" className="mr-1 shrink-0 text-xl text-gold" />)}
        <p className="flex items-center gap-2 text-xs text-fg-secondary">
          <Icon name="clock" className="shrink-0" />
          {t.doneCheck}
        </p>
        <TradeFoot>
          <Button variant="primary" className="mx-auto min-w-60" onClick={onClose}>
            {t.toInventory}
          </Button>
        </TradeFoot>
      </div>
    );
  }

  const withPlayer = ledger.partners.some((entry) => entry.id === negotiation.partnerId && entry.kind === 'pc');
  const edit = (line: TransferLine | null) => {
    setPapers(undefined);
    setEditing(line);
  };
  const run = async (key: string, action: () => Promise<unknown>, done?: string) => {
    setBusy(key);
    try {
      await action();
      if (done) showToast(done);
    } catch (err) {
      console.error('[trades] Negotiation step failed:', err);
      if (isTooLarge(err)) showToast(t.tooLarge, 'warning');
      else showFailure(err, t.failed);
    } finally {
      setBusy(null);
    }
  };
  const confirm = () =>
    void run('confirm', async () => {
      const agreed = !negotiation.myConfirmed;
      const status = await ledger.confirmTrade(negotiation.trade.id, agreed);
      if (status === 'completed') setCompleted(true);
    });
  const theirEmpty = !theirs || (isEmptyOffer(theirs) && theirPapers.length === 0);
  // Both sides give something in a trade; giving alone is a gift
  const ownEmpty = !!mine && isEmptyOffer(mine) && myPapers.length === 0;
  const paperGone = [...myPapers, ...theirPapers].some((paper) => paper.gone);
  const waits = busy !== null || settled;
  const lacks = mine && !settled ? lackingIn(held, mine) : null;
  const lost = lacks && !isEmptyOffer(lacks) ? goods.lineText(lacks) : null;

  const sideText = (line: TransferLine, laid: number) => offerText(goods, line, laid, t, lang);
  const ownPapers = (papers ?? myPapers).length;

  if (editing && !settled) {
    const changed = papers !== undefined || JSON.stringify(editing) !== JSON.stringify(mine && cappedOffer(mine, held));
    return (
      <div className="space-y-5" data-unsaved={changed || undefined}>
        {!theirEmpty && theirs && <p className="text-xs text-fg-secondary">{formatMessage(t.theyGive, { name: partner, what: sideText(theirs, theirPapers.length) })}</p>}
        <OfferPicker source={source} value={editing} onChange={setEditing} goods={goods} papers={place && withPlayer ? { place, laid: myPapers, onChange: setPapers, partner } : null} dictionary={dictionary} lang={lang} />
        <TradeFoot>
          {(!isEmptyOffer(editing) || ownPapers > 0) && <p className="basis-full text-center text-xs text-fg-secondary">{formatMessage(t.youGive, { what: sideText(editing, ownPapers) })}</p>}
          <Button variant="ghost" disabled={waits} onClick={() => edit(null)}>
            {t.cancelEdit}
          </Button>
          <Button
            variant="primary"
            className="mx-auto min-w-52"
            busy={busy === 'revise'}
            disabled={waits || !mayAccept(negotiation.partnerState)}
            onClick={() => void run('revise', () => ledger.reviseOffer(negotiation.trade.id, editing, papers).then(() => edit(null)), t.offerChanged)}
          >
            {t.putOnTable}
          </Button>
        </TradeFoot>
      </div>
    );
  }

  const nothing = (text: string) => <p className="text-sm text-fg-secondary">{text}</p>;
  // Its own documents say their title here; the list loads only where some lie
  const ownLaid = place && myPapers.length > 0 && !settled;
  return (
    // eslint-disable-next-line jsx-a11y-x/click-events-have-key-events -- a tap only skips the flight, which ends by itself
    <div ref={view} className="space-y-5" onClick={phase === 'flying' ? finish : undefined}>
      <p className="text-xs text-fg-secondary">{t.tableIntro}</p>
      <div className="grid grid-cols-1 gap-x-8 gap-y-6 md:grid-cols-2">
        <Side name="mine" holder={ledger.characterId} ledger={ledger} title={t.yourOffer} confirmed={myConfirmed} dictionary={dictionary}>
          {!mine ? nothing(t.unreadable) : ownEmpty ? nothing(t.ownFirst) : (!isEmptyOffer(mine) || !ownLaid) && things(mine, ownLaid ? null : paperLines(myPapers), source)}
          {ownLaid && <TradePapers key={negotiation.trade.distributionId} place={place} laid={myPapers} partner={partner} dictionary={dictionary} />}
          {lost && <Alert tone="warning">{formatMessage(t.lost, { what: lost })}</Alert>}
          <div className="text-center">
            <Button size="sm" variant="ghost" icon="pencil" disabled={waits || !mine || !mayAccept(negotiation.partnerState)} onClick={() => mine && edit(cappedOffer(mine, held))}>
              {t.changeOffer}
            </Button>
          </div>
        </Side>
        <Side name="theirs" holder={negotiation.partnerId} ledger={ledger} title={formatMessage(t.theirOffer, { name: partner })} confirmed={theirConfirmed} dictionary={dictionary}>
          {!theirs ? nothing(t.unreadable) : theirEmpty ? nothing(t.waitingCounter) : things(theirs, paperLines(theirPapers))}
        </Side>
      </div>
      <NameHint state={negotiation.partnerState} dictionary={dictionary} />
      <p className="flex items-start gap-2 text-xs text-fg-secondary">
        <Icon name="info" className="mt-0.5 shrink-0" />
        {myPapers.length + theirPapers.length > 0 ? dictionary.documents.trade.confirmHint : t.confirmHint}
      </p>
      <TradeFoot>
        <Button variant="ghost" onClick={onBack} disabled={waits}>
          {t.back}
        </Button>
        <ConfirmButton size="md" variant="danger" className="mr-auto" confirmLabel={t.cancelConfirm} busy={busy === 'cancel'} disabled={waits} onConfirm={() => run('cancel', () => ledger.cancelTrade(negotiation.trade.id).then(onBack), t.tableCancelled)}>
          {t.cancelTrade}
        </ConfirmButton>
        {negotiation.myConfirmed && !settled ? (
          <Button variant="secondary" busy={busy === 'confirm'} disabled={waits || theirEmpty || !mine} onClick={confirm}>
            {t.unconfirm}
          </Button>
        ) : (
          <AcceptButton state={negotiation.partnerState} label={t.confirm} busy={busy === 'confirm'} disabled={waits || theirEmpty || !mine || paperGone || ownEmpty || !!lost} onAccept={confirm} dictionary={dictionary} />
        )}
      </TradeFoot>
    </div>
  );
}

function Side({ name, holder, ledger, title, confirmed, dictionary, children }: Pick<TradeStep, 'ledger' | 'dictionary'> & { name: 'mine' | 'theirs'; holder: string; title: string; confirmed: boolean; children: ReactNode }) {
  const t = dictionary.trades;
  const mark = useRef<HTMLSpanElement>(null);
  const before = useRef(confirmed);
  useEffect(() => {
    if (confirmed && !before.current) pulse(mark.current, 1.3);
    before.current = confirmed;
  }, [confirmed]);
  return (
    <section data-side={name} className="space-y-3">
      <header className="flex items-center gap-3.5">
        <HolderFace holder={holder} picture={ledger.faces.get(holder)} />
        <div className="min-w-0 flex-1">
          <h3 className="realm-picture-rows__name">{title}</h3>
          <p className={confirmed ? 'text-xs font-semibold text-gold' : 'text-xs text-fg-secondary'} aria-live="polite">
            {confirmed ? t.confirmed : t.notConfirmed}
          </p>
        </div>
        <span ref={mark} className={confirmed ? 'mr-3 text-2xl text-gold' : 'mr-3 text-2xl text-fg-secondary'}>
          <Icon name={confirmed ? 'check-circle' : 'clock'} />
        </span>
      </header>
      {children}
    </section>
  );
}
