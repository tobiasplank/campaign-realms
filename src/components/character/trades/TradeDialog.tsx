/**
 * Gifts and trades of a character (inventory tab): open offers and
 * negotiations, a new offer in two steps (who, then what) and the
 * negotiation table where both sides see each other's offer live and
 * confirm. A gift waits for the other side to accept; a trade needs a
 * counter-offer and both confirmations. Documents may lie beside coins and
 * items of a trade between player characters (TradePapers). For an NPC the member it is
 * assigned to or a DM role answers.
 */
import { useContext, useEffect, useMemo, useState } from 'react';
import { AcceptButton, NameHint } from '../../campaign/workspace/AcceptButton';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import OptionCard from '../../base/OptionCard';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/documents';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import { AlreadyDecidedError } from '../../../lib/campaign/alreadyDecided';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { HeldItem, Holdings, TransferLine } from '../../../lib/campaign/inventory';
import { mayAccept } from '../../../lib/campaign/nameState';
import { isEmptyOffer, lineKey, withItemCount, type ItemFilter } from '../../../lib/campaign/offerPicker';
import { isTooLarge } from '../../../lib/campaign/inventoryStore';
import { EMPTY_LINE } from '../../../lib/campaign/trades';
import { formatMessage } from '../../../lib/ui/format';
import { showFailure, showToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView, Negotiation } from '../useInventoryLedger';
import { SheetPapersContext } from '../../documents/SheetPapers';
import type { PaperDraft } from '../../../lib/campaign/tradePapers';
import OfferPicker from './OfferPicker';
import PaperLine from './PaperLine';
import '../../../styles/sheet.css';

const TradePapers = later(() => import('./TradePapers'), { spinner: true });

type View = { kind: 'list' } | { kind: 'target' } | { kind: 'offer'; target: Target } | { kind: 'table'; tradeId: string };
type Target = { kind: 'pc' | 'npc'; id: string; name: string; giftOnly?: true } | { kind: 'party'; id: string; name: string };
type Mode = 'gift' | 'trade';

interface TradeDialogProps {
  open: boolean;
  onClose: () => void;
  ledger: InventoryLedgerView;
  /** What the character can give: its holdings minus what open offers set aside */
  available: Holdings;
  book: CurrencyBook;
  labelOf: (item: HeldItem) => string;
  categoryOf: (item: HeldItem) => Exclude<ItemFilter, 'all'>;
  lineText: (line: TransferLine) => string;
  dictionary: TranslationDictionary;
  lang: string;
  /** Opens a negotiation directly (e.g. from the trades section) */
  initialTrade?: string | null;
  /** Starts with choosing who to trade with or give to, instead of the list */
  startNew?: boolean;
  /** Already in a new offer, as a gift ("Give away" on an item) */
  give?: HeldItem | null;
}

export default function TradeDialog({ open, onClose, ledger, available, book, labelOf, categoryOf, lineText, dictionary, lang, initialTrade = null, startNew = false, give = null }: TradeDialogProps) {
  const t = dictionary.trades;
  const [view, setView] = useState<View>({ kind: 'list' });
  useEffect(() => {
    if (open) setView(initialTrade ? { kind: 'table', tradeId: initialTrade } : startNew ? { kind: 'target' } : { kind: 'list' });
  }, [open, initialTrade, startNew]);
  const title = view.kind === 'target' ? t.chooseTarget : view.kind === 'offer' ? formatMessage(t.offerTo, { name: view.target.name }) : view.kind === 'table' ? t.tableTitle : t.dialogTitle;

  return (
    <Dialog open={open} onClose={onClose} title={title} closeLabel={dictionary.ui.close} size="lg">
      {view.kind === 'list' && <TradeList ledger={ledger} lineText={lineText} dictionary={dictionary} onNew={() => setView({ kind: 'target' })} onOpen={(tradeId) => setView({ kind: 'table', tradeId })} />}
      {view.kind === 'target' && <TargetStep ledger={ledger} dictionary={dictionary} onBack={() => setView({ kind: 'list' })} onPick={(target) => setView({ kind: 'offer', target })} />}
      {view.kind === 'offer' && (
        <OfferStep
          target={view.target}
          give={give && (available.items.find((item) => lineKey(item) === lineKey(give)) ?? null)}
          ledger={ledger}
          available={available}
          book={book}
          labelOf={labelOf}
          categoryOf={categoryOf}
          dictionary={dictionary}
          lang={lang}
          onBack={() => setView({ kind: 'target' })}
          onDone={() => setView({ kind: 'list' })}
        />
      )}
      {view.kind === 'table' && (
        <NegotiationTable
          negotiation={ledger.negotiations.find((item) => item.trade.id === view.tradeId) ?? null}
          ledger={ledger}
          available={available}
          book={book}
          labelOf={labelOf}
          categoryOf={categoryOf}
          lineText={lineText}
          dictionary={dictionary}
          lang={lang}
          onBack={() => setView({ kind: 'list' })}
        />
      )}
    </Dialog>
  );
}

/** Open offers and negotiations; `inline` leaves out the intro and the new-offer button (the trades section has its own) */
export function TradeList({
  ledger,
  lineText,
  dictionary,
  onNew,
  onOpen,
  inline = false,
}: {
  ledger: InventoryLedgerView;
  lineText: (line: TransferLine) => string;
  dictionary: TranslationDictionary;
  onNew: () => void;
  onOpen: (tradeId: string) => void;
  inline?: boolean;
}) {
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
  const empty = ledger.trades.length === 0 && ledger.negotiations.length === 0;

  return (
    <div className="space-y-4">
      {!inline && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-fg-muted">{t.listIntro}</p>
          <Button variant="primary" size="sm" icon="plus" onClick={onNew} disabled={ledger.partners.length === 0 && ledger.parties.length === 0}>
            {t.newOffer}
          </Button>
        </div>
      )}
      {empty && <p className={inline ? 'text-xs text-fg-muted' : 'py-6 text-center text-xs text-fg-muted'}>{t.none}</p>}
      {ledger.negotiations.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.negotiations}</h3>
          <ul className="space-y-2">
            {ledger.negotiations.map((item) => (
              <li key={item.trade.id}>
                <button type="button" className="realm-trade-row" onClick={() => onOpen(item.trade.id)}>
                  <Icon name="handshake" className="text-accent" />
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-sm font-semibold text-fg">{item.partnerName || t.unknownCharacter}</span>
                    <span className="block truncate text-2xs text-fg-muted">{negotiationState(item, dictionary)}</span>
                  </span>
                  {item.waitingForMe && <span className="realm-trade-dot" aria-hidden="true" />}
                  <Icon name="chevron-right" className="text-fg-faint" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {ledger.trades.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{t.gifts}</h3>
          <ul className="space-y-2">
            {ledger.trades.map((trade) => {
              const key = trade.distributionId;
              const partner = trade.partnerName || t.unknownCharacter;
              return (
                <li key={key} className="space-y-2 rounded-md border border-line-subtle bg-surface-sunken p-3 text-xs">
                  <p className="font-semibold text-fg">{formatMessage(trade.outgoing ? t.outgoing : t.incoming, { character: partner })}</p>
                  <p className="text-fg-secondary">{formatMessage(t.youGet, { what: lineText(trade.gets) })}</p>
                  <p className="text-fg-secondary">{formatMessage(t.youGive, { what: lineText(trade.gives) })}</p>
                  {trade.reason && <p className="text-2xs text-fg-muted">{trade.reason}</p>}
                  {!trade.outgoing && <NameHint state={trade.partnerState} dictionary={dictionary} />}
                  <div className="flex flex-wrap items-center gap-2">
                    {trade.outgoing ? (
                      <>
                        <span className="text-2xs text-fg-muted">{t.waiting}</span>
                        <Button size="sm" variant="ghost" icon="close" busy={deciding === `withdrawn:${key}`} disabled={deciding !== null} onClick={() => void decide(key, 'withdrawn', t.withdrawn)}>
                          {t.withdraw}
                        </Button>
                      </>
                    ) : (
                      <>
                        <AcceptButton state={trade.partnerState} label={t.accept} busy={deciding === `applied:${key}`} disabled={deciding !== null} onAccept={() => void decide(key, 'applied', t.accepted)} dictionary={dictionary} />
                        <Button size="sm" variant="ghost" icon="close" busy={deciding === `declined:${key}`} disabled={deciding !== null} onClick={() => void decide(key, 'declined', t.declined)}>
                          {t.decline}
                        </Button>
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
  if (item.myConfirmed && !item.theirConfirmed) return t.stateYouConfirmed;
  if (item.theirConfirmed && !item.myConfirmed) return t.stateTheyConfirmed;
  return item.trade.changedBy === item.side ? t.stateTheirTurn : t.stateYourTurn;
}

function TargetStep({ ledger, dictionary, onBack, onPick }: { ledger: InventoryLedgerView; dictionary: TranslationDictionary; onBack: () => void; onPick: (target: Target) => void }) {
  const t = dictionary.trades;
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const match = (name: string) => !needle || name.toLocaleLowerCase().includes(needle);
  const groups: { label: string; icon: 'users' | 'user' | 'package'; targets: Target[] }[] = [
    { label: t.targetCharacters, icon: 'users', targets: ledger.partners.filter((partner) => partner.kind === 'pc' && match(partner.name)) },
    { label: t.targetNpcs, icon: 'user', targets: ledger.partners.filter((partner) => partner.kind === 'npc' && match(partner.name)) },
    { label: t.targetParties, icon: 'package', targets: ledger.parties.filter((party) => match(party.name)).map((party) => ({ kind: 'party' as const, id: party.id, name: party.name })) },
  ];
  return (
    <div className="space-y-4">
      <SearchField label={t.searchTarget} hideLabel value={query} onChange={setQuery} placeholder={t.searchTarget} clearLabel={dictionary.ui.clearSearch} />
      {groups.map(
        (group) =>
          group.targets.length > 0 && (
            <section key={group.label} className="space-y-2">
              <h3 className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{group.label}</h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {group.targets.map((target) => (
                  <li key={`${target.kind}:${target.id}`}>
                    <button type="button" className="realm-trade-row" onClick={() => onPick(target)}>
                      <Icon name={group.icon} className="text-accent" />
                      <span className="min-w-0 flex-1 truncate text-left text-sm text-fg">{target.name}</span>
                      <Icon name="chevron-right" className="text-fg-faint" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
      {groups.every((group) => group.targets.length === 0) && <p className="py-4 text-center text-xs text-fg-muted">{t.noTargets}</p>}
      <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack}>
        {t.back}
      </Button>
    </div>
  );
}

function OfferStep({
  target,
  give,
  ledger,
  available,
  book,
  labelOf,
  categoryOf,
  dictionary,
  lang,
  onBack,
  onDone,
}: {
  target: Target;
  give: HeldItem | null;
  ledger: InventoryLedgerView;
  available: Holdings;
  book: CurrencyBook;
  labelOf: (item: HeldItem) => string;
  categoryOf: (item: HeldItem) => Exclude<ItemFilter, 'all'>;
  dictionary: TranslationDictionary;
  lang: string;
  onBack: () => void;
  onDone: () => void;
}) {
  const t = dictionary.trades;
  // Party storages and NPCs the member acts for take gifts only
  const giftOnly = target.kind === 'party' || !!target.giftOnly;
  const [mode, setMode] = useState<Mode>(giftOnly || give ? 'gift' : 'trade');
  const [offer, setOffer] = useState<TransferLine>(() => (give ? withItemCount(EMPTY_LINE, give, 1) : EMPTY_LINE));
  const [reason, setReason] = useState('');
  const place = useContext(SheetPapersContext);
  const [papers, setPapers] = useState<PaperDraft[]>([]);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      if (target.kind === 'party') {
        await ledger.deposit(target.id, offer.coins, offer.items, reason.trim());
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

  return (
    <div className="space-y-5">
      {target.kind !== 'party' && target.giftOnly && <p className="text-xs text-fg-muted">{t.giftOnlyHint}</p>}
      {!giftOnly && (
        <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={t.mode}>
          <OptionCard role="radio" checked={mode === 'trade'} onSelect={() => setMode('trade')} icon="handshake" title={t.modeTrade} description={target.kind === 'npc' ? t.modeTradeNpcHint : t.modeTradeHint} />
          <OptionCard role="radio" checked={mode === 'gift'} onSelect={() => setMode('gift')} icon="gift" title={t.modeGift} description={t.modeGiftHint} />
        </div>
      )}
      <OfferPicker source={available} value={offer} onChange={setOffer} book={book} labelOf={labelOf} categoryOf={categoryOf} dictionary={dictionary} lang={lang} />
      {place && mode === 'trade' && target.kind === 'pc' && <TradePapers place={place} laid={[]} onChange={setPapers} partner={target.name} dictionary={dictionary} />}
      {place && mode === 'trade' && target.kind === 'npc' && <p className="text-2xs text-fg-muted">{dictionary.documents.trade.npcHint}</p>}
      {mode === 'gift' && <TextField label={t.reason} value={reason} onChange={setReason} maxLength={200} />}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-3">
        <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack} disabled={busy}>
          {t.back}
        </Button>
        <Button variant="primary" size="sm" icon={mode === 'trade' ? 'handshake' : 'gift'} busy={busy} disabled={busy || (isEmptyOffer(offer) && (mode === 'gift' || papers.length === 0))} onClick={() => void send()}>
          {target.kind === 'party' ? dictionary.partyStorage.submitDeposit : mode === 'trade' ? t.openTable : t.submit}
        </Button>
      </div>
    </div>
  );
}

function NegotiationTable({
  negotiation,
  ledger,
  available,
  book,
  labelOf,
  categoryOf,
  lineText,
  dictionary,
  lang,
  onBack,
}: {
  negotiation: Negotiation | null;
  ledger: InventoryLedgerView;
  available: Holdings;
  book: CurrencyBook;
  labelOf: (item: HeldItem) => string;
  categoryOf: (item: HeldItem) => Exclude<ItemFilter, 'all'>;
  lineText: (line: TransferLine) => string;
  dictionary: TranslationDictionary;
  lang: string;
  onBack: () => void;
}) {
  const t = dictionary.trades;
  const [editing, setEditing] = useState<TransferLine | null>(null);
  const place = useContext(SheetPapersContext);
  // Undefined while nobody touched them: what lies there stays
  const [papers, setPapers] = useState<PaperDraft[] | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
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
    return { coins, items };
  }, [available, negotiation?.mine]);

  if (!negotiation) {
    return (
      <div className="space-y-4">
        <p className="py-6 text-center text-xs text-fg-muted">{t.tableGone}</p>
        <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack}>
          {t.back}
        </Button>
      </div>
    );
  }
  const partner = negotiation.partnerName || t.unknownCharacter;
  const { myPapers, theirPapers } = negotiation;
  const withPlayer = ledger.partners.some((entry) => entry.id === negotiation.partnerId && entry.kind === 'pc');
  const edit = (line: TransferLine | null) => {
    setPapers(undefined);
    setEditing(line);
  };
  const goods = (line: TransferLine, count: number) => (isEmptyOffer(line) ? count === 0 && <p className="text-sm text-fg">{t.nothingYet}</p> : <p className="text-sm text-fg">{lineText(line)}</p>);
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
      const status = await ledger.confirmTrade(negotiation.trade.id, !negotiation.myConfirmed);
      if (status === 'completed') {
        showToast(t.completed);
        onBack();
      }
    });
  const theirEmpty = !negotiation.theirs || (isEmptyOffer(negotiation.theirs) && theirPapers.length === 0);
  // Both sides give something in a trade; giving alone is a gift
  const ownEmpty = !!negotiation.mine && isEmptyOffer(negotiation.mine) && myPapers.length === 0;
  const paperGone = [...myPapers, ...theirPapers].some((paper) => paper.gone);

  return (
    <div className="space-y-5">
      <p className="text-xs text-fg-muted">{formatMessage(t.tableIntro, { name: partner })}</p>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <section className="realm-trade-side" data-confirmed={negotiation.myConfirmed || undefined}>
          <header className="flex items-center justify-between gap-2">
            <h3 className="font-serif font-bold text-heading">{t.yourOffer}</h3>
            <ConfirmState confirmed={negotiation.myConfirmed} dictionary={dictionary} />
          </header>
          {editing ? (
            <>
              <OfferPicker source={source} value={editing} onChange={setEditing} book={book} labelOf={labelOf} categoryOf={categoryOf} dictionary={dictionary} lang={lang} />
              {place && withPlayer && <TradePapers place={place} laid={myPapers} onChange={setPapers} partner={partner} dictionary={dictionary} />}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  icon="check"
                  busy={busy === 'revise'}
                  disabled={busy !== null || !mayAccept(negotiation.partnerState)}
                  onClick={() => void run('revise', () => ledger.reviseOffer(negotiation.trade.id, editing, papers).then(() => edit(null)), t.offerChanged)}
                >
                  {t.putOnTable}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => edit(null)}>
                  {t.cancelEdit}
                </Button>
              </div>
            </>
          ) : (
            <>
              {negotiation.mine ? goods(negotiation.mine, myPapers.length) : <p className="text-sm text-fg">{t.unreadable}</p>}
              {myPapers.length > 0 &&
                (place ? (
                  <TradePapers key={negotiation.trade.distributionId} place={place} laid={myPapers} partner={partner} dictionary={dictionary} />
                ) : (
                  <PaperLines papers={myPapers} dictionary={dictionary} />
                ))}
              {ownEmpty && <p className="text-2xs text-fg-muted">{t.ownFirst}</p>}
              <Button size="sm" variant="ghost" icon="pencil" disabled={busy !== null || !negotiation.mine || !mayAccept(negotiation.partnerState)} onClick={() => edit(negotiation.mine ?? EMPTY_LINE)}>
                {t.changeOffer}
              </Button>
            </>
          )}
        </section>
        <section className="realm-trade-side" data-confirmed={negotiation.theirConfirmed || undefined}>
          <header className="flex items-center justify-between gap-2">
            <h3 className="font-serif font-bold text-heading">{formatMessage(t.theirOffer, { name: partner })}</h3>
            <ConfirmState confirmed={negotiation.theirConfirmed} dictionary={dictionary} />
          </header>
          {negotiation.theirs ? goods(negotiation.theirs, theirPapers.length) : <p className="text-sm text-fg">{t.unreadable}</p>}
          <PaperLines papers={theirPapers} dictionary={dictionary} />
          {theirEmpty && <p className="text-2xs text-fg-muted">{t.waitingCounter}</p>}
        </section>
      </div>
      <NameHint state={negotiation.partnerState} dictionary={dictionary} />
      <p className="flex items-center gap-1.5 text-2xs text-fg-muted">
        <Icon name="info" />
        {myPapers.length + theirPapers.length > 0 ? dictionary.documents.trade.confirmHint : t.confirmHint}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" icon="arrow-left" onClick={onBack} disabled={busy !== null}>
            {t.back}
          </Button>
          <Button variant="danger" size="sm" icon="close" busy={busy === 'cancel'} disabled={busy !== null} onClick={() => void run('cancel', () => ledger.cancelTrade(negotiation.trade.id).then(onBack), t.tableCancelled)}>
            {t.cancelTrade}
          </Button>
        </div>
        {negotiation.myConfirmed ? (
          <Button variant="secondary" size="sm" icon="undo" busy={busy === 'confirm'} disabled={busy !== null || editing !== null || theirEmpty || !negotiation.mine} onClick={confirm}>
            {t.unconfirm}
          </Button>
        ) : (
          <AcceptButton state={negotiation.partnerState} label={t.confirm} busy={busy === 'confirm'} disabled={busy !== null || editing !== null || theirEmpty || !negotiation.mine || paperGone || ownEmpty} onAccept={confirm} dictionary={dictionary} />
        )}
      </div>
    </div>
  );
}

function PaperLines({ papers, dictionary }: { papers: Negotiation['myPapers']; dictionary: TranslationDictionary }) {
  if (papers.length === 0) return null;
  return (
    <ul className="space-y-1.5">
      {papers.map((paper) => (
        <PaperLine key={paper.id} look={paper.look} gone={paper.gone} dictionary={dictionary} />
      ))}
    </ul>
  );
}

function ConfirmState({ confirmed, dictionary }: { confirmed: boolean; dictionary: TranslationDictionary }) {
  const t = dictionary.trades;
  return (
    <span className={`flex items-center gap-1 text-2xs ${confirmed ? 'text-success' : 'text-fg-muted'}`}>
      <Icon name={confirmed ? 'check-circle' : 'clock'} />
      {confirmed ? t.confirmed : t.notConfirmed}
    </span>
  );
}
