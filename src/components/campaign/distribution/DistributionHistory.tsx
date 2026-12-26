/**
 * Distribution log for DM roles (phase P2c): every distribution, exchange
 * and party storage transfer of the campaign, opened with the DM key.
 * Transfers whose sides don't match are marked; they don't count.
 * Transfers the automat could not check wait here for a DM role's word
 * (audit WP-05c, TransferAutomat), with a hint when entries can't be read.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import { later } from '../../base/Later';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import type { Locale } from '../../../i18n';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import type { Identity } from '../../../lib/crypto/identity';
import { checkTransfer, decideConditionRequest, InventoryError, isAlreadyDecided, entryHolder, entryValid, incompleteHolders, openConditionRequests, type OpenedEntry } from '../../../lib/campaign/inventoryStore';
import { errorTone } from '../../../lib/ui/serverMessage';
import { showToast } from '../../../lib/ui/toast';
import type { CampaignPlayer } from '../../../lib/characters/server';
import { formatMessage } from '../../../lib/ui/format';
import type { PartyData } from '../workspace/usePartyData';
import { itemsText, signedPurse } from './shared';
import { checkedHolders, confirmTransfer, unreadTransfers, waitingTransfers, type WaitingTransfer } from '../../../lib/campaign/transferChecks';
import { holderNames, type DistributionLedger } from './useDistributionLedger';
import { isNegotiated, useWaitingPapers } from './useWaitingPapers';

const PaperLine = later(() => import('../../character/trades/PaperLine'));

interface DistributionHistoryProps {
  campaignId: string;
  identity: Identity;
  ledger: DistributionLedger;
  reload: () => void;
  members: CampaignPlayer[];
  parties: PartyData;
  dictionary: TranslationDictionary;
  lang: Locale;
}

interface Group {
  id: string;
  at: string;
  entries: OpenedEntry[];
}

const PAGE = 15;

export default function DistributionHistory({ campaignId, identity, ledger: loaded, reload, members, parties, dictionary, lang }: DistributionHistoryProps) {
  const t = dictionary.distributionHistory;
  const c = dictionary.currencies;
  const [shown, setShown] = useState(PAGE);
  const [deciding, setDeciding] = useState<string | null>(null);

  const groups = new Map<string, Group>();
  for (const opened of loaded.entries) {
    const id = opened.entry.distributionId ?? opened.entry.id;
    const group = groups.get(id) ?? { id, at: opened.entry.createdAt, entries: [] };
    group.entries.push(opened);
    groups.set(id, group);
  }
  const list = [...groups.values()].sort((a, b) => b.at.localeCompare(a.at));
  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? dictionary.roster.unknownCharacter;
  const nameOf = holderNames(loaded, parties, dictionary);
  const holderName = (opened: OpenedEntry) => nameOf(entryHolder(opened.entry));
  const unreadableNames = loaded.unreadableHolders.map(nameOf);
  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const ic = dictionary.itemConditions;
  const requests = openConditionRequests(loaded.entries, loaded.book);
  const closed = unreadTransfers(loaded.entries, loaded.unread);
  const waiting = waitingTransfers(loaded.entries).filter((transfer) => !closed.some((item) => item.distributionId === transfer.distributionId));
  const incomplete = incompleteHolders(loaded.unread);
  const papers = useWaitingPapers(campaignId, waiting, loaded.keys, identity);
  const ch = t.checks;
  const listed = new Intl.ListFormat(lang, { type: 'conjunction' });
  const holdingsHint = (transfer: WaitingTransfer): string | null => {
    const holders = checkedHolders(transfer).filter((holder) => incomplete.has(holder));
    if (holders.length === 0) return checkedHolders(transfer).some((holder) => loaded.uncertain === null || loaded.uncertain.has(holder)) ? ch.unread.rules : null;
    return formatMessage(ch.unread.holdings[holders.some((holder) => incomplete.get(holder) === 'lasting') ? 'lasting' : 'waiting'], { names: listed.format(holders.map(nameOf)) });
  };
  const confirm = async (transfer: WaitingTransfer) => {
    setDeciding(`confirm:${transfer.distributionId}`);
    try {
      const outcome = await confirmTransfer(campaignId, transfer, await ensureCampaignKeys(campaignId, identity), identity);
      showToast({ confirmed: ch.confirmed, gone: ch.gone, missing: ch.paperMissing, waiting: ch.paperWaiting }[outcome], outcome === 'confirmed' ? 'success' : outcome === 'gone' ? 'info' : 'warning');
      reload();
    } catch (err) {
      console.error('[inventory] Confirming a transfer failed:', err);
      // A trade with papers names its reason with a code, in a text the member can read
      const named = err instanceof InventoryError && err.code !== null;
      showToast(named ? err.message : ch.failed, named ? errorTone(err) : 'danger');
      reload();
    } finally {
      setDeciding(null);
    }
  };
  const declineTransfer = async (distributionId: string) => {
    setDeciding(`decline:${distributionId}`);
    try {
      showToast((await checkTransfer(campaignId, distributionId, false)) ? ch.declined : ch.gone, 'info');
      reload();
    } catch (err) {
      console.error('[inventory] Deciding a transfer failed:', err);
      showToast(ch.failed, 'danger');
    } finally {
      setDeciding(null);
    }
  };
  const decide = async (distributionId: string, decision: 'applied' | 'declined') => {
    setDeciding(`${decision}:${distributionId}`);
    try {
      await decideConditionRequest(campaignId, distributionId, decision);
      showToast(decision === 'applied' ? ic.accepted : ic.declined);
      reload();
    } catch (err) {
      if (isAlreadyDecided(err)) {
        showToast(ic.alreadyDecided, 'info');
        return reload();
      }
      console.error('[conditions] Deciding a repair request failed:', err);
      showToast(ic.decideFailed, 'danger');
    } finally {
      setDeciding(null);
    }
  };

  return (
    <div className="space-y-3">
      {requests.length > 0 && (
        <section className="space-y-2 rounded-xl border border-warning-line bg-warning-surface p-4" aria-labelledby="repair-requests">
          <h3 id="repair-requests" className="font-serif text-base font-bold text-heading">
            {ic.requestsHeading}
          </h3>
          <p className="text-2xs text-fg-muted">{ic.requestsIntro}</p>
          <ul className="space-y-2">
            {requests.map((opened) => {
              const id = opened.entry.distributionId!;
              const gained = opened.change.items.filter((item) => item.quantity > 0);
              const lost = opened.change.items.filter((item) => item.quantity < 0).map((item) => ({ ...item, quantity: -item.quantity }));
              return (
                <li key={id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-surface p-3 text-xs">
                  <span className="min-w-0 space-y-0.5">
                    <span className="block font-semibold text-fg">{holderName(opened)}</span>
                    <span className="block text-fg-secondary">
                      {formatMessage(t.exchange, { given: itemsText(lost, loaded.labelOf, lang), received: itemsText(gained, loaded.labelOf, lang) })}
                    </span>
                    {Object.keys(opened.change.coins).length > 0 && <span className="block text-fg-muted">{signedPurse(opened.change.coins, loaded.book, c, lang)}</span>}
                  </span>
                  <span className="flex gap-2">
                    <Button size="sm" variant="primary" icon="check" busy={deciding === `applied:${id}`} disabled={deciding !== null} onClick={() => void decide(id, 'applied')}>
                      {ic.accept}
                    </Button>
                    <Button size="sm" variant="ghost" icon="close" busy={deciding === `declined:${id}`} disabled={deciding !== null} onClick={() => void decide(id, 'declined')}>
                      {ic.decline}
                    </Button>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {waiting.length + closed.length > 0 && (
        <section className="space-y-2 rounded-xl border border-warning-line bg-warning-surface p-4" aria-labelledby="transfer-checks">
          <h3 id="transfer-checks" className="font-serif text-base font-bold text-heading">
            {ch.heading}
          </h3>
          <p className="text-2xs text-fg-muted">{ch.intro}</p>
          <ul className="space-y-2">
            {waiting.map((transfer) => {
              const id = transfer.distributionId;
              const first = transfer.entries[0];
              const hint = holdingsHint(transfer);
              const laid = papers.get(id);
              return (
                <li key={id} className="space-y-2 rounded-md bg-surface p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">{t.kinds[first.change.kind ?? 'dm']}</span>
                    <span className="text-fg-muted">{formatMessage(t.by, { name: memberName(first.entry.authorId) })}</span>
                    <span className="text-fg-faint">{date.format(new Date(transfer.createdAt))}</span>
                  </div>
                  <ul className="space-y-1">
                    {transfer.entries.map((opened) => {
                      const goods = [signedPurse(opened.change.coins, loaded.book, c, lang), itemsText(opened.change.items, loaded.labelOf, lang, true)].filter(Boolean).join(' · ');
                      const given = Array.isArray(laid) ? laid.filter((paper) => paper.giverId === opened.entry.characterId) : [];
                      // "Nothing" only once it is certain that no paper lies there
                      const nothing = given.length === 0 && (Array.isArray(laid) || !isNegotiated(transfer));
                      return (
                        <li key={opened.entry.id} className="space-y-1">
                          <span className="flex flex-wrap justify-between gap-3">
                            <span className="flex items-center gap-1.5 text-fg-secondary">
                              <Icon name={opened.entry.partyId ? 'flag' : 'user'} className="text-fg-faint" />
                              {holderName(opened)}
                            </span>
                            <span className="text-fg">{goods || (nothing && dictionary.trades.nothing)}</span>
                          </span>
                          {given.length > 0 && (
                            <ul className="space-y-1">
                              {given.map((paper) => (
                                <PaperLine key={paper.id} look={paper.look} gone={paper.gone} given={ch.gives} dictionary={dictionary} />
                              ))}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {laid === 'failed' && <p className="text-warning">{ch.papersUnknown}</p>}
                  {hint && <p className="text-warning">{hint}</p>}
                  <span className="flex gap-2">
                    <Button size="sm" variant="primary" icon="check" busy={deciding === `confirm:${id}`} disabled={deciding !== null} onClick={() => void confirm(transfer)}>
                      {ch.confirm}
                    </Button>
                    <Button size="sm" variant="ghost" icon="close" busy={deciding === `decline:${id}`} disabled={deciding !== null} onClick={() => void declineTransfer(id)}>
                      {ch.decline}
                    </Button>
                  </span>
                </li>
              );
            })}
            {closed.map(({ distributionId: id, ...transfer }) => (
              <li key={id} className="space-y-2 rounded-md bg-surface p-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg">{listed.format(transfer.holders.map(nameOf))}</span>
                  <span className="text-fg-muted">{formatMessage(t.by, { name: memberName(transfer.authorId) })}</span>
                  <span className="text-fg-faint">{date.format(new Date(transfer.createdAt))}</span>
                </div>
                <p className="text-warning">{ch.unread.transfer[transfer.outlook]}</p>
                <Button size="sm" variant="ghost" icon="close" busy={deciding === `decline:${id}`} disabled={deciding !== null} onClick={() => void declineTransfer(id)}>
                  {ch.decline}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="space-y-1">
        <h3 className="font-serif text-base font-bold text-heading">{t.heading}</h3>
        <p className="text-2xs text-fg-muted">{t.intro}</p>
      </div>
      {loaded.unreadable > 0 && <Alert tone="info">{formatMessage(t.unreadable, { count: loaded.unreadable, holders: unreadableNames.join(', ') })}</Alert>}
      {list.length === 0 ? (
        <p className="text-sm text-fg-muted">{t.empty}</p>
      ) : (
        <ul className="divide-y divide-line-subtle rounded-xl border border-line-subtle realm-surface">
          {list.slice(0, shown).map((group) => {
            // A request that was granted shows what came, any other one what was asked for
            const answer = group.entries.find((opened) => opened.change.kind === 'answer');
            const granted = answer !== undefined && answer.change.items.length > 0;
            const sides = answer ? group.entries.filter((opened) => (opened === answer) === granted) : group.entries;
            const first = sides[0] ?? group.entries[0];
            const kind = first.entry.authorRole === 'dm' && first.change.kind !== 'replace' && first.change.kind !== 'answer' ? 'dm' : (first.change.kind ?? 'dm');
            const status = first.entry.status;
            const mismatch = group.entries.some((opened) => opened.change.kind !== 'ask' && !entryValid(opened, loaded.entries, loaded.book));
            const reasons = answer ? group.entries.flatMap((opened) => (opened.change.reason ? [`${memberName(opened.entry.authorId)}: ${opened.change.reason}`] : [])) : group.entries.flatMap((opened) => (opened.change.reason ? [opened.change.reason] : [])).slice(0, 1);
            return (
              <li key={group.id} className="space-y-2 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-fg">{t.kinds[kind]}</span>
                  <span className="text-fg-muted">{formatMessage(t.by, { name: memberName(first.entry.authorId) })}</span>
                  <span className="text-fg-faint">{date.format(new Date(group.at))}</span>
                  {status !== 'applied' && <Tag variant={status === 'pending' ? 'warning' : 'neutral'}>{t.statuses[status]}</Tag>}
                  {status === 'applied' && first.entry.checkState === 'waiting' && <Tag variant="warning">{t.waitingCheck}</Tag>}
                  {mismatch && (
                    <span title={t.mismatchHint}>
                      <Tag variant="danger">{t.mismatch}</Tag>
                    </span>
                  )}
                </div>
                {reasons.map((reason) => (
                  <p key={reason} className="text-xs text-fg-secondary">
                    {reason}
                  </p>
                ))}
                <ul className="space-y-1">
                  {sides.map((opened) => {
                    const coins = signedPurse(opened.change.coins, loaded.book, c, lang);
                    const items = itemsText(opened.change.items, loaded.labelOf, lang, true);
                    return (
                      <li key={opened.entry.id} className="flex flex-wrap justify-between gap-3 text-xs">
                        <span className="flex items-center gap-1.5 text-fg-secondary">
                          <Icon name={opened.entry.partyId ? 'flag' : 'user'} className="text-fg-faint" />
                          {holderName(opened)}
                        </span>
                        {/* A side of a negotiated trade may have given papers, which the ledger doesn't name */}
                        <span className="text-fg">{[coins, items].filter(Boolean).join(' · ') || (opened.change.offers ? t.noGoods : dictionary.trades.nothing)}</span>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
        </ul>
      )}
      {list.length > shown && (
        <Button size="sm" variant="ghost" icon="chevron-down" onClick={() => setShown((value) => value + PAGE)}>
          {t.showMore}
        </Button>
      )}
    </div>
  );
}
