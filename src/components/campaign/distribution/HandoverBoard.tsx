/**
 * Handovers and repairs that wait for a DM role's word (audit WP-05c,
 * TransferAutomat; redesign step 19): both sides with what they give, and
 * why the app could not check them by itself.
 */
import { useState, type ReactNode } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import ConfirmButton from '../../base/ConfirmButton';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import type { Locale } from '../../../i18n';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import '../../../styles/campaign.css';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { checkTransfer, decideConditionRequest, entryHolder, incompleteHolders, InventoryError, isAlreadyDecided, type OpenedEntry } from '../../../lib/campaign/inventoryStore';
import { comesOf, goesOf, isNothing } from '../../../lib/campaign/ledgerLines';
import { checkedHolders, confirmTransfer, type WaitingTransfer } from '../../../lib/campaign/transferChecks';
import { dayTime } from '../../../lib/ui/dayTime';
import { formatMessage } from '../../../lib/ui/format';
import { showFailure, showToast } from '../../../lib/ui/toast';
import type { PartyData } from '../workspace/usePartyData';
import HolderFace from '../shared/HolderFace';
import { thingsText } from './LogRow';
import { holderNames, waitingHandovers, type DistributionLedger } from './useDistributionLedger';
import { isNegotiated, useWaitingPapers } from './useWaitingPapers';

const PaperLine = later(() => import('../../character/trades/PaperLine'));

interface HandoverBoardProps {
  campaignId: string;
  identity: Identity;
  ledger: DistributionLedger;
  reload: () => void;
  members: CampaignPlayer[];
  parties: PartyData;
  dictionary: TranslationDictionary;
  lang: Locale;
}

export default function HandoverBoard({ campaignId, identity, ledger, reload, members, parties, dictionary, lang }: HandoverBoardProps) {
  const t = dictionary.distributionHistory;
  const ch = t.checks;
  const ic = dictionary.itemConditions;
  const [deciding, setDeciding] = useState<string | null>(null);
  const { repairs, closed, transfers } = waitingHandovers(ledger);
  const incomplete = incompleteHolders(ledger.unread);
  const papers = useWaitingPapers(campaignId, transfers, ledger.keys, identity);
  const nameOf = holderNames(ledger, parties, dictionary);
  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? dictionary.roster.unknownCharacter;
  const listed = new Intl.ListFormat(lang, { type: 'conjunction' });
  const when = (at: string, author: string) => formatMessage(t.when, { when: dayTime(lang, at), name: memberName(author) });

  const holdingsHint = (transfer: WaitingTransfer): string | null => {
    const holders = checkedHolders(transfer).filter((holder) => incomplete.has(holder));
    if (holders.length === 0) return checkedHolders(transfer).some((holder) => ledger.uncertain === null || ledger.uncertain.has(holder)) ? ch.unread.rules : null;
    return formatMessage(ch.unread.holdings[holders.some((holder) => incomplete.get(holder) === 'lasting') ? 'lasting' : 'waiting'], { names: listed.format(holders.map(nameOf)) });
  };
  /** One decision at a time; afterwards the ledger is read again */
  const decide = async (key: string, work: () => Promise<void>, failed: (err: unknown) => void) => {
    setDeciding(key);
    try {
      await work();
    } catch (err) {
      failed(err);
    } finally {
      setDeciding(null);
      reload();
    }
  };
  const confirm = (transfer: WaitingTransfer) =>
    decide(
      `yes:${transfer.distributionId}`,
      async () => {
        const outcome = await confirmTransfer(campaignId, transfer, await ensureCampaignKeys(campaignId, identity), identity);
        showToast({ confirmed: ch.confirmed, gone: ch.gone, missing: ch.paperMissing, waiting: ch.paperWaiting }[outcome], outcome === 'confirmed' ? 'success' : outcome === 'gone' ? 'info' : 'warning');
      },
      (err) => {
        console.error('[inventory] Confirming a transfer failed:', err);
        // A trade with papers names its reason with a code, in a text the member can read
        showFailure(err, ch.failed, err instanceof InventoryError && err.code !== null);
      },
    );
  const decline = (distributionId: string) =>
    decide(
      `no:${distributionId}`,
      async () => showToast((await checkTransfer(campaignId, distributionId, false)) ? ch.declined : ch.gone, 'info'),
      (err) => {
        console.error('[inventory] Deciding a transfer failed:', err);
        showToast(ch.failed, 'danger');
      },
    );
  const repair = (distributionId: string, decision: 'applied' | 'declined') =>
    decide(
      `${decision === 'applied' ? 'yes' : 'no'}:${distributionId}`,
      async () => {
        await decideConditionRequest(campaignId, distributionId, decision);
        showToast(decision === 'applied' ? ic.accepted : ic.declined);
      },
      (err) => {
        if (isAlreadyDecided(err)) return showToast(ic.alreadyDecided, 'info');
        console.error('[conditions] Deciding a repair request failed:', err);
        showToast(ic.decideFailed, 'danger');
      },
    );

  const answers = (id: string, no: string, onNo: () => Promise<void>, yes: ReactNode) => (
    <div className="-mr-2 mt-1 flex flex-wrap justify-end gap-x-1">
      <ConfirmButton variant="danger" confirmLabel={ch.declineSure} busy={deciding === `no:${id}`} disabled={deciding !== null} onConfirm={onNo}>
        {no}
      </ConfirmButton>
      {yes}
    </div>
  );
  /** One side of a handover; the giver stands first */
  const side = (opened: OpenedEntry, transfer: WaitingTransfer) => {
    const holder = entryHolder(opened.entry);
    const { coins, items } = opened.change;
    const [goes, comes] = [goesOf({ holder, coins, items }), comesOf({ holder, coins, items })];
    const laid = papers.get(transfer.distributionId);
    const given = Array.isArray(laid) ? laid.filter((paper) => paper.giverId === opened.entry.characterId) : [];
    // "Nothing" only once it is certain that no paper lies there
    const nothing = given.length === 0 && (Array.isArray(laid) || !isNegotiated(transfer));
    const words = !isNothing(goes)
      ? formatMessage(ch.givesThings, { things: thingsText(goes, ledger, dictionary, lang) })
      : transfer.entries.length === 1
        ? formatMessage(ch.getsThings, { things: thingsText(comes, ledger, dictionary, lang) })
        : nothing
          ? ch.givesNothing
          : null;
    return (
      <div key={opened.entry.id} className="min-w-0 space-y-1 text-center">
        <span className="flex justify-center">
          <HolderFace holder={holder} picture={ledger.pictures.get(holder)} />
        </span>
        <p className="break-words text-sm font-semibold text-fg">{nameOf(holder)}</p>
        {words && <p className="break-words text-xs text-fg">{words}</p>}
        {given.length > 0 && (
          <ul className="text-left">
            {given.map((paper) => (
              <PaperLine key={paper.id} look={paper.look} gone={paper.gone} given={ch.gives} dictionary={dictionary} />
            ))}
          </ul>
        )}
      </div>
    );
  };

  if (repairs.length + closed.length + transfers.length === 0) return <p className="text-sm text-fg-secondary">{ch.none}</p>;
  return (
    <div className="space-y-8">
      {transfers.length + closed.length > 0 && (
        <section className="space-y-3" aria-label={ch.heading}>
          {transfers.map((transfer) => {
            const id = transfer.distributionId;
            const gives = (opened: OpenedEntry) => Number(!isNothing(goesOf({ holder: '', ...opened.change })));
            const sides = [...transfer.entries].sort((a, b) => gives(b) - gives(a));
            const mutual = isNegotiated(transfer) || transfer.entries.every((opened) => gives(opened) === 1);
            const hint = holdingsHint(transfer);
            return (
              <div key={id} className="space-y-2">
                <div className="realm-surface p-4">
                  <p className="mb-3 text-xs text-fg-secondary">
                    {t.kinds[transfer.entries[0].change.kind ?? 'dm']} · {when(transfer.createdAt, transfer.entries[0].entry.authorId)}
                  </p>
                  <div className={sides.length === 2 ? 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3' : 'space-y-4'}>
                    {sides.length === 2 ? (
                      <>
                        {side(sides[0], transfer)}
                        <Icon name={mutual ? 'swap' : 'arrow-right'} className="mt-3 text-xl text-fg-secondary" />
                        {side(sides[1], transfer)}
                      </>
                    ) : (
                      sides.map((opened) => side(opened, transfer))
                    )}
                  </div>
                  {answers(
                    id,
                    ch.decline,
                    () => decline(id),
                    <Button size="sm" variant="ghost" busy={deciding === `yes:${id}`} disabled={deciding !== null} onClick={() => void confirm(transfer)}>
                      {ch.confirm}
                    </Button>,
                  )}
                </div>
                {(hint || papers.get(id) === 'failed') && (
                  <Alert tone="warning" title={ch.whyNot}>
                    {[hint, papers.get(id) === 'failed' ? ch.papersUnknown : null].filter(Boolean).join(' ')}
                  </Alert>
                )}
              </div>
            );
          })}
          {closed.map(({ distributionId: id, ...transfer }) => (
            <div key={id} className="space-y-2">
              <div className="realm-surface p-4">
                <p className="text-sm font-semibold text-fg">{listed.format(transfer.holders.map(nameOf))}</p>
                <p className="text-xs text-fg-secondary">{when(transfer.createdAt, transfer.authorId)}</p>
                {answers(id, ch.decline, () => decline(id), null)}
              </div>
              <Alert tone="warning" title={ch.whyNot}>
                {ch.unread.transfer[transfer.outlook]}
              </Alert>
            </div>
          ))}
          <p className="text-sm text-fg-secondary">{ch.intro}</p>
        </section>
      )}
      {repairs.length > 0 && (
        <section aria-labelledby="repair-requests">
          <h3 id="repair-requests" className="font-serif text-2xl font-medium text-heading">
            {ic.requestsHeading}
          </h3>
          <p className="mb-2 text-xs text-fg-secondary">{ic.requestsIntro}</p>
          <ul className="realm-surface realm-list-rule px-4">
            {repairs.map((opened) => {
              const id = opened.entry.distributionId!;
              const holder = entryHolder(opened.entry);
              const { coins, items } = opened.change;
              return (
                <li key={id} className="py-3">
                  <div className="flex items-start gap-3">
                    <HolderFace holder={holder} picture={ledger.pictures.get(holder)} />
                    <div className="min-w-0 flex-1">
                      <p className="break-words text-sm font-semibold text-fg">{nameOf(holder)}</p>
                      <p className="break-words text-xs text-fg-secondary">
                        {formatMessage(t.exchange, { given: thingsText(goesOf({ holder, coins, items }), ledger, dictionary, lang), received: thingsText(comesOf({ holder, coins, items }), ledger, dictionary, lang) })}
                      </p>
                    </div>
                  </div>
                  {answers(
                    id,
                    ic.decline,
                    () => repair(id, 'declined'),
                    <Button size="sm" variant="ghost" busy={deciding === `yes:${id}`} disabled={deciding !== null} onClick={() => void repair(id, 'applied')}>
                      {ic.accept}
                    </Button>,
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
