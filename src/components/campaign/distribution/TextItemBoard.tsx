/**
 * Overview of the text items of a campaign for DM roles (plan
 * 20261221_plan_next_stage/06_text_items.md, phases 3, 4 and 7): who carries
 * which, replacing them with real items, what became of others of the same
 * name, and what is secretly prepared behind one until it is revealed.
 */
import { useEffect, useRef, useState } from 'react';
import { useConfirmation } from '../../base/ConfirmBar';
import ActionMenu, { type ActionMenuItem } from '../../base/ActionMenu';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import DetailDrawer from '../../base/DetailDrawer';
import Dialog from '../../base/Dialog';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import SegmentedControl from '../../base/SegmentedControl';
import Tag from '../../base/Tag';
import TextField from '../../base/TextField';
import Toggle from '../../base/Toggle';
import TextItemPicture from '../../character/sheet/TextItemPicture';
import ItemSymbol from '../../character/sheet/ItemSymbol';
import { entryImage } from '../../../lib/srd/entryImage';
import { KIND_ICONS } from '../../character/sheet/itemIcons';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/players';
import { campaignPath, textBoardPath } from '../../../lib/campaign/invites';
import { holderKey, INVENTORY_LIMITS, textMark } from '../../../lib/campaign/inventory';
import { decideCharacterTrade, InventoryError, lockedChest, type ChangeDraft } from '../../../lib/campaign/inventoryStore';
import { alsoHeld, replaceDraft, undoDraft, type HeldText, type Holder } from '../../../lib/campaign/textReplace';
import type { Identity } from '../../../lib/crypto/identity';
import { uuidV7 } from '../../../lib/crypto/campaignContent';
import { cardKind } from '../../../lib/items/cards';
import { bookExchanges, exchangeThenOpen, type MissedChange } from '../../../lib/items/exchangeBooking';
import { closedState, openItemToAll } from '../../../lib/items/exchangeItems';
import { sameHeld, type TextExchange, type TextRow } from '../../../lib/items/textBoard';
import { textLineOf, withLeft, withPrepared } from '../../../lib/items/textNoteLines';
import { type TextItemNotes } from '../../../lib/items/textNotes';
import { changeTextNotes } from '../../../lib/items/textNotesStore';
import { parseContentRef } from '../../../lib/srd/content';
import { withHidden } from '../../../lib/campaignContent/newAddress';
import { CONTENT_NAME_MAX, contentNameTarget, contentTemplateTarget, storeContentDetails, storeHandoff } from '../../../lib/ui/handoff';
import { formatMessage } from '../../../lib/ui/format';
import { showToast, showUndoToast } from '../../../lib/ui/toast';
import { useDelayedFlag } from '../../../lib/ui/useDelayedFlag';
import { rememberTextItem, takeTextItem } from '../../../lib/items/textItemHandoff';
import type { PartyData } from '../workspace/usePartyData';
import { holderNames, type DistributionLedger } from './useDistributionLedger';
import '../../../styles/campaign.css';

// Loaded with the first text item someone replaces
const ReplaceDialog = later(() => import('./ReplaceDialog'));

type Filter = 'open' | 'replaced' | 'left';
type Choosing = { mode: 'replace' | 'prepare'; targets: [HeldText, ...HeldText[]]; chosen: string | null };

interface TextItemBoardProps {
  campaignId: string;
  campaignPublicId: string;
  identity: Identity;
  ledger: DistributionLedger;
  reload: () => void;
  parties: PartyData;
  dictionary: TranslationDictionary;
  lang: Locale;
}

const holderOf = (key: string): Holder => (key.startsWith('party:') ? { partyId: key.slice('party:'.length) } : { characterId: key });

export default function TextItemBoard({ campaignId, campaignPublicId, identity, ledger, reload, parties, dictionary, lang }: TextItemBoardProps) {
  const t = dictionary.textBoard;
  const { board, keys } = ledger;
  const [filter, setFilter] = useState<Filter>('open');
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const [removing, setRemoving] = useState<HeldText[] | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  /** Why the last change failed, shown in the window it was started from: a toast would stay behind it */
  const [failure, setFailure] = useState<string | null>(null);
  const windowOpen = useRef(false);
  useEffect(() => {
    windowOpen.current = Boolean(openKey || choosing || removing);
  }, [openKey, choosing, removing]);
  const busy = useDelayedFlag(working !== null);
  // One entry id per holder and choice: a second click, or a retry after a lost answer, counts once
  const ids = useRef(new Map<string, string>());
  const idFor = ({ holder, item }: HeldText, ref: string) => {
    const key = `${holder}|${textLineOf(item).name}#${textMark(item)}|${ref}`;
    const id = ids.current.get(key) ?? uuidV7();
    ids.current.set(key, id);
    return id;
  };
  const confirmation = useConfirmation(t.cancel);
  const holderName = holderNames(ledger, parties, dictionary);
  const listed = (names: string[]) => new Intl.ListFormat(lang, { type: 'conjunction' }).format(names);
  const itemName = (ref: string) => ledger.labelOf({ ref: ledger.items.content.current(ref), quantity: 1 });

  // Back from making a new item, or sent here from an NPC's inventory: go on with the text item that was open
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !board) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const created = params.get('created');
    if (created) {
      params.delete('created');
      window.history.replaceState(window.history.state, '', `${window.location.pathname}?${params.toString()}`);
    }
    const waiting = takeTextItem(campaignId);
    const [found, ...rest] = waiting?.held.flatMap(({ holder, name, mark }) => board.held.filter((entry) => sameHeld(entry, { holder, item: { name, quantity: 1, mark } }))) ?? [];
    if (!waiting || !found) return;
    const ref = created ? (ledger.items.content.list('item').find((entry) => parseContentRef(entry.ref)?.source === 'campaign' && entry.ref.startsWith(`campaign:${created}@`))?.ref ?? null) : null;
    setChoosing({ mode: waiting.mode, targets: [found, ...rest.concat(alsoHeld(board.held, found).filter((other) => !rest.includes(other)))], chosen: ref });
  }, [board, campaignId, ledger.items]);

  if (!board) return <Alert tone="warning">{t.failed}</Alert>;

  const failureText = (what: string, err: unknown) => {
    console.error(`[text items] ${what} failed:`, err);
    const locked = lockedChest(err);
    return locked ? dictionary.distribution[locked] : t.actionFailed;
  };
  const failureTone = (err: unknown) => (lockedChest(err) ? 'warning' : 'danger');
  /** Runs one change at a time; resolves with whether it was stored */
  const run = async (key: string, what: string, work: () => Promise<void>): Promise<boolean> => {
    if (working) return false;
    setWorking(key);
    setFailure(null);
    try {
      await work();
      return true;
    } catch (err) {
      const text = failureText(what, err);
      if (windowOpen.current) setFailure(text);
      else showToast(text, failureTone(err));
      return false;
    } finally {
      setWorking(null);
      reload();
    }
  };

  const nameOfDraft = (draft: ChangeDraft) => holderName(holderKey(draft));
  /** Says where nothing happened, and why */
  const tellMissed = (missed: readonly MissedChange[], gone: string, item: string) => {
    for (const [why, message] of [['gone', gone], ['offered', t.missedOffered]] as const) {
      const names = missed.filter((entry) => entry.why === why).map(({ draft }) => nameOfDraft(draft));
      if (names.length > 0) showToast(formatMessage(message, { item, names: listed(names) }), 'warning');
    }
  };

  const takeBack = async (done: { draft: ChangeDraft; item: HeldText['item'] }[]) => {
    try {
      const missed = await bookExchanges(campaignId, keys, identity, ledger, done.map(({ draft, item }) => undoDraft(draft, item)));
      tellMissed(missed, t.undoMissed, '');
      if (missed.length === 0) showToast(t.undone);
    } catch (err) {
      showToast(failureText('Taking an exchange back', err), failureTone(err));
    }
    reload();
  };

  const exchange = (targets: HeldText[], ref: string) =>
    run('exchange', 'Exchanging a text item', async () => {
      const booked = targets.map((target) => ({ draft: replaceDraft(idFor(target, ref), holderOf(target.holder), target.item, ref), item: target.item }));
      const drafts = booked.map(({ draft }) => draft);
      // Whoever carries it must be able to read it, also after a trade; references find the revision everyone can open
      const open = closedState(ledger.items, ref) ? () => openItemToAll(campaignId, keys, identity, ledger.context, ref) : null;
      const { missed, opened } = await exchangeThenOpen(drafts, () => bookExchanges(campaignId, keys, identity, ledger, drafts), open);
      ids.current.clear();
      const counted = booked.filter(({ draft }) => !missed.some((other) => other.draft.id === draft.id));
      tellMissed(missed, t.missed, targets[0].item.name);
      if (!opened) showToast(formatMessage(t.notOpened, { item: itemName(ref) }), 'warning');
      if (counted.length > 0) showUndoToast(formatMessage(t.replaced, { item: targets[0].item.name, new: itemName(ref), names: listed(counted.map(({ draft }) => nameOfDraft(draft))) }), () => takeBack(counted));
    });

  /** An exchange whose item the players can't see (closed again, or opening it failed) */
  const show = (id: string, ref: string) =>
    run(id, 'Opening an item to the players', async () => {
      await openItemToAll(campaignId, keys, identity, ledger.context, ref);
      showToast(formatMessage(t.shown, { item: itemName(ref) }));
    });

  const note = (key: string, change: (notes: TextItemNotes) => TextItemNotes, done: string) =>
    run(key, 'Saving a note', async () => {
      await changeTextNotes(campaignId, keys, identity, change);
      showToast(done);
    });

  /** An offer nobody answers would keep the item locked */
  const endOffers = (row: TextRow) =>
    run(row.key, 'Ending an offer', async () => {
      const trades = [...new Set(row.holdings.flatMap((entry) => entry.trades ?? []))];
      let ended = 0;
      for (const trade of trades) {
        try {
          await decideCharacterTrade(campaignId, trade, 'withdrawn');
          ended += 1;
        } catch (err) {
          // Decided meanwhile
          if (!(err instanceof InventoryError && err.status === 404)) throw err;
        }
      }
      showToast(formatMessage(ended > 0 ? t.offerEnded : t.offerGone, { item: row.item.name }), ended > 0 ? 'success' : 'info');
    });

  const setLeft = (row: TextRow, left: boolean) =>
    note(row.key, (notes) => row.holdings.reduce((next, { holder }) => withLeft(next, holder, row.line, left, board.history), notes), formatMessage(left ? t.leftDone : t.reopened, { item: row.item.name }));

  const choose = (row: TextRow, mode: Choosing['mode'], chosen: string | null = null) => {
    // Where it can be exchanged now comes first
    const [first, ...rest] = [...row.holdings].sort((a, b) => Number(a.offered === true) - Number(b.offered === true));
    setOpenKey(null);
    setFailure(null);
    setChoosing({ mode, targets: [first, ...rest, ...alsoHeld(board.held, first).filter((other) => !rest.some((entry) => sameHeld(entry, other)))], chosen });
  };
  const open = (row: TextRow) => {
    setFailure(null);
    setOpenKey(row.key);
  };
  /** One holder: at once, with undo. Several: the dialog asks where */
  const reveal = (row: TextRow, ref: string) => {
    const current = ledger.items.content.current(ref);
    if (row.holdings.length > 1 || alsoHeld(board.held, row.holdings[0]).length > 0) choose(row, 'replace', current);
    else void exchange(row.holdings, current).then((done) => done && setOpenKey(null));
  };

  const create = ({ mode, targets }: Choosing, template: string | null) => {
    const { item } = targets[0];
    rememberTextItem(campaignId, { mode, held: targets.slice(0, 1).map((target) => ({ holder: target.holder, name: target.item.name, mark: textMark(target.item) })) });
    storeHandoff(contentNameTarget(campaignId, 'item'), item.name, CONTENT_NAME_MAX);
    storeContentDetails(campaignId, 'item', { ...(item.text ? { description: item.text } : {}), ...(mode === 'prepare' ? { secret: true } : {}) });
    const parsed = template ? parseContentRef(template) : null;
    const params = new URLSearchParams({ kind: 'item', return: textBoardPath(campaignPublicId) });
    if (parsed?.source === 'srd') storeHandoff(contentTemplateTarget(campaignId, 'item'), parsed.slug, CONTENT_NAME_MAX);
    const address = new URL(`${campaignPath(campaignPublicId)}/content/new?${params}`, window.location.origin);
    window.location.assign(withHidden(address.href, mode === 'prepare'));
  };

  const menu = (row: TextRow): ActionMenuItem[] => [
    { id: 'details', label: dictionary.ui.details, icon: 'info', onSelect: () => open(row) },
    { id: 'prepare', label: row.prepared ? t.prepareChange : t.prepare, icon: 'eye-off', onSelect: () => choose(row, 'prepare', row.prepared) },
    ...(row.prepared ? [{ id: 'unprepare', label: t.prepareRemove, icon: 'close' as const, onSelect: () => void note(row.key, (notes) => withPrepared(notes, row.line, null, board.history), t.prepareRemoved) }] : []),
    filter === 'left' ? { id: 'reopen', label: t.reopen, icon: 'undo', onSelect: () => void setLeft(row, false) } : { id: 'leave', label: t.leave, icon: 'check', onSelect: () => void setLeft(row, true) },
    ...(row.holdings.some((entry) => entry.trades?.length)
      ? [
          {
            id: 'end-offer',
            label: t.endOffer,
            icon: 'handshake' as const,
            onSelect: () =>
              confirmation.ask({
                key: row.key,
                text: formatMessage(t.endOfferSure, { item: row.item.name, names: listed(row.holdings.filter((entry) => entry.trades?.length).map(({ holder }) => holderName(holder))) }),
                label: t.endOffer,
                run: async () => void (await endOffers(row)),
              }),
          },
        ]
      : []),
    {
      id: 'remove',
      label: t.remove,
      icon: 'trash',
      tone: 'danger',
      separated: true,
      onSelect: () => {
        setFailure(null);
        setRemoving(row.holdings);
      },
    },
  ];

  const rows = filter === 'left' ? board.left : board.open;
  const shown = [...board.open, ...board.left].find((row) => row.key === openKey) ?? null;
  const preparedItem = shown?.prepared ? ledger.items.content.get('item', ledger.items.content.current(shown.prepared)) : null;
  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'medium' });
  const offeredText = (held: readonly HeldText[]) => formatMessage(t.offered, { names: listed(held.filter((entry) => entry.offered).map(({ holder }) => holderName(holder))) });
  const holdersText = (row: TextRow) => row.holdings.map(({ holder, item }) => formatMessage(t.holderCount, { holder: holderName(holder), count: item.quantity })).join(' · ');

  return (
    <section className="realm-frame realm-frame--standard space-y-4 rounded-xl border border-line-gold bg-surface p-4 sm:p-5" aria-labelledby="text-items">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="text-items" className="font-serif text-lg font-bold text-heading">
          {t.heading}
        </h3>
        <SegmentedControl<Filter>
          label={t.filter}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: t.filters.open },
            { value: 'replaced', label: t.filters.replaced },
            { value: 'left', label: t.filters.left },
          ]}
        />
      </div>

      {filter === 'replaced' ? (
        board.exchanges.length === 0 ? (
          <p className="text-sm text-fg-muted">{t.noneReplaced}</p>
        ) : (
          <ul className="space-y-2">
            {board.exchanges.map((exchange) => (
              <ExchangeRow key={`${exchange.holder}-${exchange.id}`} exchange={exchange} holder={holderName(exchange.holder)} name={itemName(exchange.to)} date={date.format(new Date(exchange.at))} busy={busy && working === exchange.id} disabled={working !== null} onShow={closedState(ledger.items, exchange.to) ? () => void show(exchange.id, exchange.to) : null} onUndo={() => void run(exchange.id, 'Taking an exchange back', () => takeBack([{ draft: exchange.draft, item: exchange.from }]))} dictionary={dictionary} />
            ))}
          </ul>
        )
      ) : rows.length === 0 ? (
        <p className="text-sm text-fg-muted">{filter === 'left' ? t.noneLeft : t.noneOpen}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => {
            const hint = filter === 'open' ? row.became : null;
            return (
              <li key={row.key} className="realm-text-item-row">
                <span className="realm-text-item-icon" aria-hidden="true">
                  <Icon name={KIND_ICONS.text} />
                </span>
                <div className="min-w-0 grow space-y-0.5">
                  <p className="flex flex-wrap items-center gap-x-2">
                    <button type="button" className="break-words text-left text-sm font-semibold text-fg hover:text-accent" aria-haspopup="dialog" onClick={() => open(row)}>
                      {row.item.name}
                    </button>
                    {row.prepared && (
                      <span className="flex items-center gap-1 text-2xs text-accent">
                        <Icon name="eye-off" />
                        {t.prepared}
                      </span>
                    )}
                  </p>
                  {row.item.text && <p className="line-clamp-1 text-2xs text-fg-muted">{row.item.text}</p>}
                  <p className="text-2xs text-fg-secondary">{holdersText(row)}</p>
                  {row.holdings.some((entry) => entry.offered) && <p className="text-2xs text-warning">{t.offeredHere}</p>}
                  {hint && <p className="text-2xs text-warning">{formatMessage(t.became, { holder: holderName(hint.holder), item: itemName(hint.to) })}</p>}
                </div>
                <div className="realm-text-item-actions">
                  {hint && (
                    <Button variant="ghost" size="sm" disabled={working !== null} busy={busy && working === row.key} onClick={() => void setLeft(row, true)}>
                      {t.leave}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" icon="swap" disabled={working !== null} onClick={() => choose(row, 'replace', hint ? ledger.items.content.current(hint.to) : null)}>
                    {hint ? t.replaceToo : t.replace}
                  </Button>
                  <ActionMenu label={formatMessage(t.actionsFor, { item: row.item.name })} items={menu(row)} />
                </div>
                {confirmation.bar(row.key)}
              </li>
            );
          })}
        </ul>
      )}

      <DetailDrawer
        open={shown !== null}
        title={shown?.item.name ?? ''}
        subtitle={shown ? holdersText(shown) : undefined}
        onClose={() => setOpenKey(null)}
        closeLabel={dictionary.ui.close}
        footer={
          shown && (
            <div className="flex flex-wrap justify-end gap-2">
              {failure && (
                <Alert tone="danger" className="basis-full">
                  {failure}
                </Alert>
              )}
              {shown.holdings.every((entry) => entry.offered) && (
                <Alert tone="warning" className="basis-full">
                  {offeredText(shown.holdings)}
                </Alert>
              )}
              {shown.prepared && closedState(ledger.items, ledger.items.content.current(shown.prepared)) === 'secret' && (
                <Alert tone="warning" className="basis-full">
                  {formatMessage(t.opensOnReveal, { item: itemName(shown.prepared) })}
                </Alert>
              )}
              <Button variant={shown.prepared ? 'ghost' : 'primary'} size="sm" icon="swap" disabled={working !== null} onClick={() => choose(shown, 'replace')}>
                {shown.prepared ? t.replaceOther : t.replace}
              </Button>
              {shown.prepared ? (
                <Button variant="primary" size="sm" icon="sparkles" busy={busy && working === 'exchange'} disabled={working !== null || shown.holdings.every((entry) => entry.offered)} onClick={() => reveal(shown, shown.prepared!)}>
                  {t.reveal}
                </Button>
              ) : (
                <Button variant="secondary" size="sm" icon="eye-off" onClick={() => choose(shown, 'prepare')}>
                  {t.prepare}
                </Button>
              )}
            </div>
          )
        }
      >
        {shown && (
          <div className="space-y-4">
            {shown.item.image && <TextItemPicture image={shown.item.image} name={shown.item.name} label={dictionary.characters.equipment.textItems.pictureOf} />}
            <p className={`whitespace-pre-wrap break-words text-sm ${shown.item.text ? 'text-fg-secondary' : 'text-fg-muted'}`}>{shown.item.text ?? t.noDescription}</p>
            {shown.prepared && (
              <section className="space-y-3 rounded-xl border border-line-subtle bg-surface-sunken p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-serif text-base font-bold text-heading">
                    <Icon name="eye-off" className="text-accent" />
                    {t.behind}
                  </h3>
                  <Tag>{t.dmOnly}</Tag>
                </div>
                <div className="flex items-center gap-3">
                  <ItemSymbol image={entryImage(preparedItem)} icon={KIND_ICONS[cardKind(shown.prepared, preparedItem?.data)]} className="realm-text-item-icon" />
                  <span className="min-w-0 grow">
                    <span className="block text-sm font-semibold text-fg">{itemName(shown.prepared)}</span>
                    {parseContentRef(shown.prepared)?.source === 'campaign' && <span className="block text-2xs text-fg-muted">{t.campaignItem}</span>}
                  </span>
                  <Button variant="ghost" size="sm" icon="pencil" aria-label={t.prepareChange} title={t.prepareChange} onClick={() => choose(shown, 'prepare', shown.prepared)} />
                </div>
                <p className="text-2xs text-fg-muted">{t.revealHint}</p>
              </section>
            )}
          </div>
        )}
      </DetailDrawer>

      {choosing && (
        <ReplaceDialog
          key={`${choosing.mode}-${choosing.targets[0].holder}-${textLineOf(choosing.targets[0].item).name}`}
          mode={choosing.mode}
          targets={choosing.targets}
          chosen={choosing.chosen}
          ledger={ledger}
          board={board}
          failure={failure}
          holderName={holderName}
          onCreate={(template) => create(choosing, template)}
          onSubmit={async (targets, ref) => {
            const line = textLineOf(targets[0].item);
            const done = choosing.mode === 'prepare' ? await note('prepare', (notes) => withPrepared(notes, line, ref, board.history), formatMessage(t.prepareDone, { item: targets[0].item.name })) : await exchange(targets, ref);
            if (done) setChoosing(null);
            return done;
          }}
          onClose={() => setChoosing(null)}
          dictionary={dictionary}
          lang={lang}
        />
      )}
      {removing && (
        <RemoveDialog
          held={removing}
          failure={failure}
          holderName={holderName}
          onRemove={async (targets, reason, changeIds) => {
            const done = await run('remove', 'Removing a text item', async () => {
              const drafts = targets.map(({ holder, item }, index): ChangeDraft => {
                const mark = textMark(item);
                return { id: changeIds[index], ...holderOf(holder), coins: {}, items: [{ name: item.name, quantity: -item.quantity, ...(mark ? { mark } : {}), ...(item.condition ? { condition: item.condition } : {}) }], reason } as ChangeDraft;
              });
              const missed = await bookExchanges(campaignId, keys, identity, ledger, drafts);
              tellMissed(missed, t.removeMissed, targets[0].item.name);
              const gone = drafts.filter((draft) => !missed.some((other) => other.draft.id === draft.id));
              if (gone.length > 0) showToast(formatMessage(t.removed, { item: targets[0].item.name, names: listed(gone.map(nameOfDraft)) }));
            });
            if (done) setRemoving(null);
            return done;
          }}
          onClose={() => setRemoving(null)}
          dictionary={dictionary}
        />
      )}
    </section>
  );
}

function ExchangeRow({ exchange, holder, name, date, busy, disabled, onShow, onUndo, dictionary }: { exchange: TextExchange; holder: string; name: string; date: string; busy: boolean; disabled: boolean; onShow: (() => void) | null; onUndo: () => void; dictionary: TranslationDictionary }) {
  const t = dictionary.textBoard;
  return (
    <li className="realm-text-item-row">
      <span className="realm-text-item-icon" aria-hidden="true">
        <Icon name="swap" />
      </span>
      <div className="min-w-0 grow space-y-0.5">
        <p className="break-words text-sm font-semibold text-fg">{formatMessage(t.nowIs, { item: exchange.from.name, new: name })}</p>
        <p className="text-2xs text-fg-secondary">{[formatMessage(t.holderCount, { holder, count: exchange.quantity }), date].join(' · ')}</p>
        {onShow && <p className="text-2xs text-warning">{t.notShown}</p>}
        {!exchange.undoable && <p className="text-2xs text-fg-muted">{exchange.answer ? t.fromRequest : t.undoGone}</p>}
      </div>
      {(exchange.undoable || onShow) && (
        <div className="realm-text-item-actions">
          {onShow && (
            <Button variant="secondary" size="sm" icon="eye" busy={busy} disabled={disabled} onClick={onShow}>
              {t.show}
            </Button>
          )}
          {exchange.undoable && (
            <Button variant="ghost" size="sm" icon="undo" busy={busy} disabled={disabled} onClick={onUndo}>
              {t.undo}
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

/** Takes a text item away without anything in return, with a reason for the log */
function RemoveDialog({ held, failure, holderName, onRemove, onClose, dictionary }: { held: HeldText[]; failure: string | null; holderName: (holder: string) => string; onRemove: (targets: HeldText[], reason: string, changeIds: string[]) => Promise<boolean>; onClose: () => void; dictionary: TranslationDictionary }) {
  const t = dictionary.textBoard;
  const [on, setOn] = useState(() => held.map((entry) => !entry.offered && entry === held.find((other) => !other.offered)));
  const [reason, setReason] = useState('');
  const [ids] = useState(() => held.map(() => uuidV7()));
  const [saving, setSaving] = useState(false);
  const busy = useDelayedFlag(saving);
  const remove = async () => {
    setSaving(true);
    if (!(await onRemove(held.filter((_, index) => on[index]), reason.trim(), ids.filter((_, index) => on[index])))) setSaving(false);
  };
  return (
    <Dialog
      open
      title={formatMessage(t.removeTitle, { item: held[0].item.name })}
      description={t.removeHint}
      onClose={onClose}
      closeLabel={dictionary.ui.close}
      footer={
        <>
          {failure && (
            <Alert tone="danger" className="basis-full">
              {failure}
            </Alert>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="danger" icon="trash" busy={busy} disabled={saving || !on.includes(true)} onClick={() => void remove()}>
            {t.remove}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {held.length === 1 ? (
          <>
            <p className="text-sm text-fg">{formatMessage(t.holding, { holder: holderName(held[0].holder), count: held[0].item.quantity })}</p>
            {held[0].offered && <Alert tone="warning">{formatMessage(t.offered, { names: holderName(held[0].holder) })}</Alert>}
          </>
        ) : (
          held.map(({ holder, item, offered }, index) => <Toggle key={holder} disabled={offered} description={offered ? t.offeredHere : undefined} checked={on[index]} onChange={(next) => setOn((current) => current.map((value, at) => (at === index ? next : value)))} label={formatMessage(t.holding, { holder: holderName(holder), count: item.quantity })} />)
        )}
        <TextField label={t.reason} value={reason} onChange={setReason} maxLength={INVENTORY_LIMITS.reason} />
      </div>
    </Dialog>
  );
}
