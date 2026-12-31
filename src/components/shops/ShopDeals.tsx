/**
 * DM roles: the last deals of a shop, newest first, and taking one back
 * (phase H; redesign). A dialog says what the character no longer has and
 * asks whether everything or only the money goes back.
 */
import { useState } from 'react';
import Alert from '../base/Alert';
import Button from '../base/Button';
import ChoiceRows from '../base/ChoiceRows';
import Dialog from '../base/Dialog';
import Icon from '../base/Icon';
import { LoadingNote } from '../base/Placeholder';
import Tag from '../base/Tag';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/items';
import '../../i18n/parts/shops';
import type { Identity } from '../../lib/crypto/identity';
import { playersUnread } from '../../lib/campaign/playersUnread';
import { defaultStage, stageName } from '../../lib/items/conditions';
import { PaperMovedError, previewUndo, undoShopTrade, type OpenShop, type UndoPreview } from '../../lib/shops';
import { recordedStages } from '../../lib/shops/order';
import { hasShelfRoom, type PlunderRecord, type RepairRecord, type ShopEvent } from '../../lib/shops/shop';
import { formatMessage } from '../../lib/ui/format';
import { showToast } from '../../lib/ui/toast';
import { priceLabel, stageLabel, type ShopContext } from './context';
import '../../styles/campaign.css';

interface ShopDealsProps {
  /** Titles of documents by id */
  titles: ReadonlyMap<string, string>;
  shop: OpenShop;
  dictionary: TranslationDictionary;
  lang: string;
  context: ShopContext;
  campaignId: string;
  identity: Identity;
  characterName: (id: string) => string;
  isNamed: (id: string) => boolean;
  onChanged: () => Promise<void>;
}

/** Deals shown at first */
const SHOWN = 4;

interface Undoing {
  event: ShopEvent;
  /** Null when the request was not found; undefined while it is looked for */
  preview: UndoPreview | null | undefined;
}

export default function ShopDeals(props: ShopDealsProps) {
  const { shop, dictionary, context, lang } = props;
  const t = dictionary.shops;
  const secret = shop.secret?.payload ?? null;
  const [undoing, setUndoing] = useState<Undoing | null>(null);
  const [all, setAll] = useState(false);
  const price = (copper: number) => priceLabel(copper, context, dictionary, lang);
  const listed = (items: string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(items);
  const lineText = (line: ShopEvent['bought'][number]) => {
    const stage = stageLabel(context, dictionary, line.condition);
    return `${line.quantity} x ${line.stockId ? (shop.payload.stock.find((entry) => entry.id === line.stockId)?.name ?? context.itemLabel(line.ref)) : context.itemLabel(line.ref)}${stage ? ` (${stage})` : ''}`;
  };
  // Old repairs keep the names of their stages while item conditions are off
  const stages = recordedStages(context.conditions);
  const stageText = (id: string | undefined) => {
    const stage = id ? stages.find((entry) => entry.id === id) : defaultStage(context.stages.length > 0 ? context.stages : stages);
    return stage ? stageName(stage, dictionary.itemConditions.stages) : '';
  };
  const repairText = (line: RepairRecord) => {
    const text = line.to
      ? formatMessage(t.repairLine, { count: line.quantity, item: context.itemLabel(line.ref), from: stageText(line.from), to: stageText(line.to) })
      : formatMessage(t.repairAsked, { count: line.quantity, item: context.itemLabel(line.ref), from: stageText(line.from), target: stageText(line.target) });
    return line.roll ? `${text} (${formatMessage(t.repairRoll, { total: line.roll.total, dc: line.roll.dc })})` : text;
  };
  const paperText = (documentId: string | null) => {
    const title = props.titles.get(documentId ?? '');
    return title ? formatMessage(t.papers.named, { title }) : t.papers.one;
  };
  const takerName = (to: string) => (to.startsWith('c:') ? props.characterName(to.slice(2)) : (context.parties.find((party) => party.id === to.slice(2))?.name ?? t.unknown));
  const sentences = (event: ShopEvent) => {
    const name = props.characterName(event.characterId);
    const bought = [...event.bought.map(lineText), ...(event.papers ?? []).map((paper) => paperText(paper.documentId))];
    const isDone = event.status !== 'declined';
    return [
      ...(bought.length > 0 ? [formatMessage(isDone ? t.deals.bought : t.deals.wantedToBuy, { name, items: listed(bought) })] : []),
      ...(event.sold.length > 0 ? [formatMessage(isDone ? t.deals.sold : t.deals.wantedToSell, { name, items: listed(event.sold.map(lineText)) })] : []),
      ...(event.repaired ? [formatMessage(t.deals.repaired, { name, items: event.repaired.map(repairText).join('; ') })] : []),
    ];
  };
  // Trades and papers taken along in one list, newest first
  const lines: ({ event: ShopEvent; at: string } | { taken: PlunderRecord; at: string })[] = [...(secret?.journal ?? []).map((event) => ({ event, at: event.at })), ...(secret?.plundered ?? []).map((taken) => ({ taken, at: taken.at }))].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  /** Whoever left the campaign stays unnamed for good, their trades can still be undone */
  const unnamed = (event: ShopEvent) => !props.isNamed(event.characterId) && playersUnread() !== null;
  const when = (at: string) => new Date(at).toLocaleString(lang, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  const startUndo = async (event: ShopEvent) => {
    setUndoing({ event, preview: undefined });
    let preview: UndoPreview | null = null;
    try {
      preview = await previewUndo(props.campaignId, context.keys, props.identity, event.characterId, event);
    } catch (err) {
      console.error('[shops] Checking the undo failed:', err);
    }
    // Closed or another one opened meanwhile
    setUndoing((current) => (current?.event === event ? { event, preview } : current));
  };

  return (
    <section aria-labelledby="shop-deals">
      <h2 id="shop-deals" className="realm-section-title !items-center">
        {t.deals.title}
        {lines.length > SHOWN && (
          <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t.showLess : t.deals.all}
          </Button>
        )}
      </h2>
      {lines.length === 0 ? (
        <p className="text-sm text-fg-secondary">{t.journalEmpty}</p>
      ) : (
        <ul className="realm-surface realm-list-rule px-4">
          {(all ? lines : lines.slice(0, SHOWN)).map((line) => {
            if ('taken' in line) {
              return (
                <li key={line.taken.id} className="flex items-start gap-3 py-3">
                  <Icon name="package" className="mt-0.5 shrink-0 text-xl text-fg-secondary" />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-semibold">{formatMessage(t.papers.taken, { items: line.taken.papers.map((paper) => formatMessage(t.papers.takenBy, { paper: paperText(paper.documentId), name: takerName(paper.to) })).join(', ') })}</p>
                    <p className="text-2xs text-fg-secondary">{when(line.at)}</p>
                  </div>
                </li>
              );
            }
            const { event } = line;
            return (
              <li key={event.id} className="flex items-start gap-3 py-3">
                <Icon name="coins" className="mt-0.5 shrink-0 text-xl text-fg-secondary" />
                <div className="min-w-0 flex-1 space-y-0.5 text-sm">
                  {sentences(event).map((sentence) => (
                    <p key={sentence} className="break-words font-semibold">
                      {sentence}
                    </p>
                  ))}
                  <p className="text-2xs text-fg-secondary">
                    {when(event.at)}
                    {event.status !== 'declined' && `, ${formatMessage(event.total >= 0 ? t.deals.paid : t.deals.received, { amount: price(Math.abs(event.total)) })}`}
                    {event.status !== 'booked' && (
                      <>
                        {' '}
                        <Tag variant={event.status === 'declined' ? 'danger' : 'neutral'}>{t.statuses[event.status]}</Tag>
                      </>
                    )}
                  </p>
                  {event.reason && <p className="text-2xs text-danger">{t.reasons[event.reason]}</p>}
                  {event.status === 'booked' && event.returnId && !event.returned && <p className="text-2xs text-warning">{t.repairPending}</p>}
                  {event.status === 'booked' && unnamed(event) && <p className="text-2xs text-warning">{dictionary.ui.nameUnread}</p>}
                </div>
                {event.status === 'booked' && (
                  <Button variant="ghost" size="sm" className="-mr-2 shrink-0" onClick={() => void startUndo(event)} disabled={unnamed(event)}>
                    {t.undo}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {undoing && <UndoDialog key={undoing.event.id} {...props} {...undoing} intro={sentences(undoing.event)} onAgain={() => void startUndo(undoing.event)} onClose={() => setUndoing(null)} />}
    </section>
  );
}

function UndoDialog({ event, preview, intro, onAgain, onClose, ...props }: ShopDealsProps & Undoing & { intro: string[]; onAgain: () => void; onClose: () => void }) {
  const { dictionary, context, shop } = props;
  const t = dictionary.shops;
  const [choice, setChoice] = useState<'money' | 'all' | null>(null);
  const [busy, setBusy] = useState(false);
  const name = props.characterName(event.characterId);
  /** Without room a paper that comes back stays with the DM roles */
  const shelfRoom = hasShelfRoom(shop.payload, shop.secret?.payload ?? {});
  const isShort = !!preview && (preview.missingItems.length > 0 || preview.missingCoins);
  const value = choice ?? (isShort ? 'money' : 'all');

  const undo = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await undoShopTrade(props.campaignId, shop.id, event, preview, value === 'money', context.keys, props.identity);
      showToast(t.undone);
      onClose();
      await props.onChanged();
    } catch (err) {
      if (err instanceof PaperMovedError) {
        showToast(t.papers.undoMoved, 'warning');
        return onAgain();
      }
      console.error('[shops] Undoing the trade failed:', err);
      showToast(t.undoFailed, 'danger');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      size="sm"
      title={t.undoTitle}
      onClose={() => !busy && onClose()}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {preview === null ? dictionary.ui.close : t.undoCancel}
          </Button>
          {preview && (
            <Button variant="primary" busy={busy} onClick={() => void undo()}>
              {value === 'money' ? t.undoMoneyDo : t.undoAllDo}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p>{intro.join(' ')}</p>
        {preview === undefined && <LoadingNote>{t.undoChecking}</LoadingNote>}
        {preview === null && <Alert tone="danger">{t.undoMissing}</Alert>}
        {preview && (
          <>
            {preview.missingItems.length > 0 && <p className="text-warning">{formatMessage(t.undoMissingItems, { name, items: preview.missingItems.map((item) => `${item.quantity} x ${context.itemLabel(item.ref)}`).join(', ') })}</p>}
            {preview.missingCoins && <p className="text-warning">{formatMessage(t.undoMissingCoins, { name })}</p>}
            <ChoiceRows
              label={t.undoWhat}
              value={value}
              onChange={setChoice}
              options={[
                { value: 'money', label: t.undoMoney, detail: t.undoMoneyHint },
                { value: 'all', label: isShort ? t.undoAnyway : t.undoAll, detail: isShort ? t.undoAnywayHint : t.undoAllHint },
              ]}
            />
            {event.papers && value === 'all' && <p className={preview.papersGone || !shelfRoom ? 'text-warning' : undefined}>{formatMessage(preview.papersGone ? t.papers.undoGone : shelfRoom ? t.papers.undoBack : t.papers.undoFull, { name })}</p>}
          </>
        )}
      </div>
    </Dialog>
  );
}
