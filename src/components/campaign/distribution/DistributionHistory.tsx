/**
 * Distribution log for DM roles (phase P2c): every distribution, exchange
 * and party storage transfer of the campaign, opened with the DM key.
 * Transfers whose sides don't match are marked; they don't count.
 * Transfers the automat could not check wait here for a DM role's word
 * (audit WP-05c, TransferAutomat).
 */
import { useCallback, useEffect, useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import Icon from '../../base/Icon';
import Tag from '../../base/Tag';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import type { Locale } from '../../../i18n';
import type { Identity } from '../../../lib/crypto/identity';
import { ensureCampaignKeys } from '../../../lib/campaign/keys';
import { loadCurrencyBook } from '../../../lib/campaign/currencyStore';
import { checkTransfer, decideConditionRequest, entryValid, fetchAllInventory, openConditionRequests, openInventory, type OpenedEntry } from '../../../lib/campaign/inventoryStore';
import { showToast } from '../../../lib/ui/toast';
import type { CurrencyBook } from '../../../lib/campaign/currency';
import type { HeldItem, ItemChange } from '../../../lib/campaign/inventory';
import { openCharacterCards } from '../../../lib/campaign/characterCards';
import type { CampaignCharacterRecord } from '../../../lib/characters/wire';
import type { CampaignPlayer } from '../../../lib/characters/server';
import type { ContentSource } from '../../../lib/rules/srd521/content';
import { useRealtime } from '../../../lib/realtime/useRealtime';
import { formatMessage } from '../../../lib/ui/format';
import type { PartyData } from '../workspace/CampaignParties';
import { itemsText, loadItemLabels, signedPurse } from './shared';
import { waitingTransfers } from '../../../lib/campaign/transferChecks';

interface DistributionHistoryProps {
  campaignId: string;
  identity: Identity;
  records: CampaignCharacterRecord[];
  members: CampaignPlayer[];
  parties: PartyData;
  sources: ContentSource[];
  dictionary: TranslationDictionary;
  lang: Locale;
}

interface Loaded {
  entries: OpenedEntry[];
  unreadable: number;
  /** Ledger keys of the holders with unreadable entries */
  unreadableHolders: string[];
  book: CurrencyBook;
  names: Map<string, string>;
  labelOf: (item: HeldItem | ItemChange) => string;
}

interface Group {
  id: string;
  at: string;
  entries: OpenedEntry[];
}

const PAGE = 15;
const LIVE = ['campaign_inventory_entries'] as const;

export default function DistributionHistory({ campaignId, identity, records, members, parties, sources, dictionary, lang }: DistributionHistoryProps) {
  const t = dictionary.distributionHistory;
  const c = dictionary.currencies;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const reload = useCallback(() => setRun((value) => value + 1), []);
  useRealtime(campaignId, LIVE, reload, { throttleMs: 1500 });

  useEffect(() => {
    let active = true;
    (async (): Promise<Loaded> => {
      const keys = await ensureCampaignKeys(campaignId, identity);
      const [response, { book }, cards, labelOf] = await Promise.all([
        fetchAllInventory(campaignId),
        loadCurrencyBook(campaignId, keys, identity),
        openCharacterCards(campaignId, records, identity),
        loadItemLabels(campaignId, keys, identity, sources, dictionary, lang),
      ]);
      const { entries, unreadable, unreadableHolders } = await openInventory(campaignId, response, { kind: 'dm', keys });
      return { entries, unreadable, unreadableHolders, book, names: new Map([...cards].map(([id, card]) => [id, card.name])), labelOf };
    })()
      .then((next) => {
        if (!active) return;
        setLoaded(next);
        setFailed(false);
      })
      .catch((err) => {
        console.error('[distribution] Loading the log failed:', err);
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [campaignId, identity, records, sources, dictionary, lang, run]);

  if (failed) return <Alert tone="warning">{t.failed}</Alert>;
  if (!loaded) {
    return (
      <p className="flex items-center gap-2 text-xs text-fg-muted">
        <Icon name="loader" className="animate-spin text-accent" />
        {t.loading}
      </p>
    );
  }

  const groups = new Map<string, Group>();
  for (const opened of loaded.entries) {
    const id = opened.entry.distributionId ?? opened.entry.id;
    const group = groups.get(id) ?? { id, at: opened.entry.createdAt, entries: [] };
    group.entries.push(opened);
    groups.set(id, group);
  }
  const list = [...groups.values()].sort((a, b) => b.at.localeCompare(a.at));
  const memberName = (id: string) => members.find((member) => member.id === id)?.name ?? dictionary.roster.unknownCharacter;
  const nameOfHolder = (holder: { characterId: string | null; partyId: string | null }) => {
    if (holder.partyId) {
      const party = parties.parties.find((entry) => entry.id === holder.partyId);
      return formatMessage(dictionary.distribution.storageOf, { party: party ? parties.nameOf(party.name) : '' });
    }
    return loaded.names.get(holder.characterId ?? '') ?? dictionary.roster.unknownCharacter;
  };
  const holderName = (opened: OpenedEntry) => nameOfHolder(opened.entry);
  const unreadableNames = loaded.unreadableHolders.map((key) =>
    nameOfHolder(key.startsWith('party:') ? { characterId: null, partyId: key.slice('party:'.length) } : { characterId: key, partyId: null }),
  );
  const date = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' });
  const ic = dictionary.itemConditions;
  const requests = openConditionRequests(loaded.entries, loaded.book);
  const waiting = waitingTransfers(loaded.entries);
  const ch = t.checks;
  const check = async (distributionId: string, confirmed: boolean) => {
    setDeciding(`${confirmed ? 'confirm' : 'decline'}:${distributionId}`);
    try {
      const decided = await checkTransfer(campaignId, distributionId, confirmed);
      showToast(!decided ? ch.gone : confirmed ? ch.confirmed : ch.declined, decided && confirmed ? 'success' : 'info');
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
      {waiting.length > 0 && (
        <section className="space-y-2 rounded-xl border border-warning-line bg-warning-surface p-4" aria-labelledby="transfer-checks">
          <h3 id="transfer-checks" className="font-serif text-base font-bold text-heading">
            {ch.heading}
          </h3>
          <p className="text-2xs text-fg-muted">{ch.intro}</p>
          <ul className="space-y-2">
            {waiting.map((transfer) => {
              const id = transfer.distributionId;
              const first = transfer.entries[0];
              return (
                <li key={id} className="space-y-2 rounded-md bg-surface p-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-fg">{t.kinds[first.change.kind ?? 'dm']}</span>
                    <span className="text-fg-muted">{formatMessage(t.by, { name: memberName(first.entry.authorId) })}</span>
                    <span className="text-fg-faint">{date.format(new Date(transfer.createdAt))}</span>
                  </div>
                  <ul className="space-y-1">
                    {transfer.entries.map((opened) => (
                      <li key={opened.entry.id} className="flex flex-wrap justify-between gap-3">
                        <span className="flex items-center gap-1.5 text-fg-secondary">
                          <Icon name={opened.entry.partyId ? 'flag' : 'user'} className="text-fg-faint" />
                          {holderName(opened)}
                        </span>
                        <span className="text-fg">{[signedPurse(opened.change.coins, loaded.book, c, lang), itemsText(opened.change.items, loaded.labelOf, lang, true)].filter(Boolean).join(' · ')}</span>
                      </li>
                    ))}
                  </ul>
                  <span className="flex gap-2">
                    <Button size="sm" variant="primary" icon="check" busy={deciding === `confirm:${id}`} disabled={deciding !== null} onClick={() => void check(id, true)}>
                      {ch.confirm}
                    </Button>
                    <Button size="sm" variant="ghost" icon="close" busy={deciding === `decline:${id}`} disabled={deciding !== null} onClick={() => void check(id, false)}>
                      {ch.decline}
                    </Button>
                  </span>
                </li>
              );
            })}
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
            const first = group.entries[0];
            const kind = first.entry.authorRole === 'dm' && first.change.kind !== 'replace' ? 'dm' : (first.change.kind ?? 'dm');
            const status = first.entry.status;
            const mismatch = group.entries.some((opened) => !entryValid(opened, loaded.entries, loaded.book));
            const reason = group.entries.find((opened) => opened.change.reason)?.change.reason;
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
                {reason && <p className="text-xs text-fg-secondary">{reason}</p>}
                <ul className="space-y-1">
                  {group.entries.map((opened) => {
                    const coins = signedPurse(opened.change.coins, loaded.book, c, lang);
                    const items = itemsText(opened.change.items, loaded.labelOf, lang, true);
                    return (
                      <li key={opened.entry.id} className="flex flex-wrap justify-between gap-3 text-xs">
                        <span className="flex items-center gap-1.5 text-fg-secondary">
                          <Icon name={opened.entry.partyId ? 'flag' : 'user'} className="text-fg-faint" />
                          {holderName(opened)}
                        </span>
                        <span className="text-fg">{[coins, items].filter(Boolean).join(' · ')}</span>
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
