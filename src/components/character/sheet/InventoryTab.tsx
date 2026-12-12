/**
 * "Inventory" tab: equipment with quantities, the armor and shield that
 * count toward Armor Class marked as equipped, and coins. Item texts open
 * in the detail drawer. In a campaign, gold and items DM roles gave or took
 * (inventory ledger, phase P2c) are added to the starting equipment. The
 * owner gives or trades with other characters (phase P2d) and answers their
 * offers here.
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { applyInventoryChanges, copperToCoins } from '../../../lib/campaign/inventory';
import { useItemCareContext } from '../useItemCare';
import RepairDrawer from './RepairDrawer';
import { defaultCurrencyBook } from '../../../lib/campaign/currency';
import CoinPurse from '../../campaign/currency/CoinPurse';
import TransferForm from '../../campaign/distribution/TransferForm';
import { itemsText } from '../../campaign/distribution/shared';
import { formatPurse } from '../../campaign/currency/labels';
import type { TransferLine } from '../../../lib/campaign/inventory';
import type { RequestDecision } from '../../../lib/campaign/inventoryWire';
import Button from '../../base/Button';
import Tag from '../../base/Tag';
import { showToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter } from './searchContext';
import { activeStages, stageName } from '../../../lib/items/conditions';
import { defaultConditionOf } from '../../../lib/items/carried';

interface InventoryTabProps {
  sheet: CharacterSheet;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  /** Changes from the campaign's inventory ledger; null outside a campaign or while loading */
  ledger?: InventoryLedgerView | null;
}

export default function InventoryTab({ sheet, content, labels, dictionary, lang, ledger = null }: InventoryTabProps) {
  const t = dictionary.characters.sheet;
  const [detailRef, setDetailRef] = useState<string | null>(null);
  const close = useCallback(() => setDetailRef(null), []);
  const item = detailRef ? content.get('item', detailRef) : null;
  const ac = sheet.armorClass;
  const isEquipped = (ref: string, condition: string | undefined) =>
    (ref === ac.armor && (ac.armorCondition ?? null) === (condition ?? null)) || (ref === ac.shield && (ac.shieldCondition ?? null) === (condition ?? null));
  const book = ledger?.book ?? defaultCurrencyBook();
  // With item conditions on, lines carry their stage and split by it
  const stages = activeStages(ledger?.conditions);
  const defaultCondition = defaultConditionOf(ledger?.conditions);
  const conditionName = (id: string | undefined) => {
    const stage = id ? stages.find((entry) => entry.id === id) : undefined;
    return stage ? stageName(stage, dictionary.itemConditions.stages) : null;
  };
  const { items, coins } = applyInventoryChanges(sheet.equipment, ledger?.changes ?? [], book, defaultCondition);
  const hasCoins = Object.keys(coins).length > 0;
  // Search ids belong to the lines of the starting equipment; lines from the ledger have none
  const baseIndex = new Map(sheet.equipment.items.map((entry, index) => [entry.item, index]));
  const visible = useSearchFilter();
  const [depositing, setDepositing] = useState(false);
  const [offering, setOffering] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const p = dictionary.partyStorage;
  const c = dictionary.itemConditions;
  const care = useItemCareContext();
  const [repairing, setRepairing] = useState<{ ref: string; condition: string } | null>(null);
  const closeRepair = useCallback(() => setRepairing(null), []);
  const labelWithCondition = (entry: Parameters<typeof itemsText>[0][number]) => {
    const base = 'ref' in entry ? labels.entry('item', entry.ref) : entry.name;
    const stage = conditionName(entry.condition);
    return stage ? `${base} (${stage})` : base;
  };
  const tr = dictionary.trades;
  // What open offers give away is set aside: forms offer only the rest
  const available = applyInventoryChanges(sheet.equipment, [...(ledger?.changes ?? []), ...(ledger?.reserved ?? [])], book, defaultCondition);
  const hasAvailable = available.items.length > 0 || Object.keys(available.coins).length > 0;
  const itemLabel = (entry: Parameters<typeof itemsText>[0][number]) => ('ref' in entry ? labels.entry('item', entry.ref) : entry.name);
  const lineText = (line: TransferLine) =>
    [formatPurse(line.coins, book, dictionary.currencies, lang), itemsText(line.items, itemLabel, lang)].filter(Boolean).join(', ') || tr.nothing;
  const decide = async (distributionId: string, decision: RequestDecision, done: string) => {
    if (!ledger) return;
    setDeciding(`${decision}:${distributionId}`);
    try {
      await ledger.decideTrade(distributionId, decision);
      showToast(done);
    } catch (err) {
      console.error('[inventory] Deciding an offer failed:', err);
      showToast(tr.failed, 'danger');
    } finally {
      setDeciding(null);
    }
  };

  return (
    <section>
      <h3 className="font-serif font-bold text-heading mb-2">{t.equipment}</h3>
      {ledger && ledger.changes.length > 0 && (
        <p className="mb-2 flex items-center gap-1.5 text-2xs text-fg-muted">
          <Icon name="package" />
          {formatMessage(t.campaignInventoryChanges, { count: ledger.changes.length })}
        </p>
      )}
      {ledger && ledger.unreadable > 0 && <p className="mb-2 text-2xs text-warning">{formatMessage(t.campaignInventoryUnreadable, { count: ledger.unreadable })}</p>}
      {items.length === 0 && !hasCoins ? (
        <p className="text-xs text-fg-muted">{t.noEquipment}</p>
      ) : (
        <ul className="divide-y divide-line-subtle text-xs">
          {items.map((entry) => {
            if (!('ref' in entry)) {
              return (
                <li key={`name:${entry.name}`} className="flex items-center gap-2 py-1.5">
                  {entry.quantity > 1 && <span className="font-mono text-fg-muted">{entry.quantity}</span>}
                  <span className="text-fg">{entry.name}</span>
                </li>
              );
            }
            const index = baseIndex.get(entry.ref);
            if (index !== undefined && !visible(searchId.item(index))) return null;
            const description = labels.text(content.get('item', entry.ref)?.description);
            const condition = conditionName(entry.condition);
            const unusable = stages.find((stage) => stage.id === entry.condition)?.unusable ?? false;
            return (
              <li key={`ref:${entry.ref}|${entry.condition ?? ''}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="flex items-center gap-2 min-w-0">
                  {entry.quantity > 1 && <span className="font-mono text-fg-muted">{entry.quantity}</span>}
                  <span className="text-fg">
                    {labels.entry('item', entry.ref)}
                    {index !== undefined && <SearchAlias id={searchId.item(index)} />}
                  </span>
                  {condition && (
                    <span className={unusable ? 'text-2xs text-danger' : 'text-2xs text-fg-muted'}>
                      <span className="sr-only">{dictionary.itemConditions.condition}: </span>
                      {condition}
                    </span>
                  )}
                  {isEquipped(entry.ref, entry.condition) && (
                    <span className="flex items-center gap-1 text-2xs text-accent">
                      <Icon name="shield-check" />
                      {t.equipped}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-3">
                  {care && entry.condition && (
                    <button
                      type="button"
                      className="realm-details-link"
                      aria-haspopup="dialog"
                      onClick={() => setRepairing({ ref: entry.ref, condition: entry.condition! })}
                    >
                      <Icon name="wrench" />
                      {c.repair}
                    </button>
                  )}
                  {description && (
                    <button type="button" className="realm-details-link" aria-haspopup="dialog" onClick={() => setDetailRef(entry.ref)}>
                      <Icon name="info" />
                      {dictionary.ui.details}
                    </button>
                  )}
                </span>
              </li>
            );
          })}
          {hasCoins && visible(searchId.coins) && (
            <li className="py-2">
              <CoinPurse purse={coins} book={book} labels={dictionary.currencies} lang={lang} onExchange={ledger?.exchange} />
            </li>
          )}
        </ul>
      )}
      {ledger && ledger.repairRequests.length > 0 && (
        <ul className="mt-3 space-y-2">
          {ledger.repairRequests.map((request) => (
            <li key={request.distributionId} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 text-xs">
              <span className="flex flex-wrap items-center gap-2">
                <Tag variant="warning">{c.repairPending}</Tag>
                <span className="text-fg-secondary">{itemsText(request.items.filter((line) => line.quantity > 0), labelWithCondition, lang)}</span>
              </span>
              <Button
                size="sm"
                variant="ghost"
                icon="close"
                busy={deciding === `repair:${request.distributionId}`}
                disabled={deciding !== null}
                onClick={() => {
                  setDeciding(`repair:${request.distributionId}`);
                  ledger
                    .withdrawRepair(request.distributionId)
                    .then(() => showToast(c.repairWithdrawn))
                    .catch(() => showToast(tr.failed, 'danger'))
                    .finally(() => setDeciding(null));
                }}
              >
                {c.repairWithdraw}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {ledger && ledger.trades.length > 0 && (
        <div className="mt-3 space-y-2">
          <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{tr.heading}</p>
          <ul className="space-y-2">
            {ledger.trades.map((trade) => {
              const partner = trade.partnerName || tr.unknownCharacter;
              const key = trade.distributionId;
              return (
                <li key={key} className="space-y-2 rounded-md border border-line-subtle bg-surface-sunken p-3 text-xs">
                  <p className="font-semibold text-fg">{formatMessage(trade.outgoing ? tr.outgoing : tr.incoming, { character: partner })}</p>
                  <p className="text-fg-secondary">{formatMessage(tr.youGet, { what: lineText(trade.gets) })}</p>
                  <p className="text-fg-secondary">{formatMessage(tr.youGive, { what: lineText(trade.gives) })}</p>
                  {trade.reason && <p className="text-2xs text-fg-muted">{trade.reason}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    {trade.outgoing ? (
                      <>
                        <Tag variant="warning">{tr.waiting}</Tag>
                        <Button size="sm" variant="ghost" icon="close" busy={deciding === `withdrawn:${key}`} disabled={deciding !== null} onClick={() => void decide(key, 'withdrawn', tr.withdrawn)}>
                          {tr.withdraw}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button size="sm" variant="primary" icon="check" busy={deciding === `applied:${key}`} disabled={deciding !== null} onClick={() => void decide(key, 'applied', tr.accepted)}>
                          {tr.accept}
                        </Button>
                        <Button size="sm" variant="ghost" icon="close" busy={deciding === `declined:${key}`} disabled={deciding !== null} onClick={() => void decide(key, 'declined', tr.declined)}>
                          {tr.decline}
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {ledger && ledger.partners.length > 0 && (
        <div className="mt-3 space-y-2">
          {offering ? (
            <TransferForm
              title={tr.title}
              hint={tr.hint}
              source={available}
              book={book}
              labelOf={itemLabel}
              targets={ledger.partners}
              targetLabel={tr.partner}
              submitLabel={tr.submit}
              heldLabel={p.held}
              askLabel={tr.ask}
              alwaysShowTarget
              dictionary={dictionary}
              onCancel={() => setOffering(false)}
              onSubmit={async (toId, chosenCoins, chosenItems, reason, asked) => {
                await ledger.offer(toId, chosenCoins, chosenItems, reason, asked);
                showToast(tr.sent);
                setOffering(false);
              }}
            />
          ) : (
            <Button size="sm" variant="ghost" icon="users" onClick={() => setOffering(true)}>
              {tr.offer}
            </Button>
          )}
        </div>
      )}
      {ledger && ledger.parties.length > 0 && hasAvailable && (
        <div className="mt-3 space-y-2">
          {depositing ? (
            <TransferForm
              title={p.depositTitle}
              source={available}
              book={book}
              labelOf={itemLabel}
              targets={ledger.parties}
              targetLabel={p.heading}
              submitLabel={p.submitDeposit}
              heldLabel={p.held}
              dictionary={dictionary}
              onCancel={() => setDepositing(false)}
              onSubmit={async (partyId, chosenCoins, chosenItems, reason) => {
                await ledger.deposit(partyId, chosenCoins, chosenItems, reason);
                showToast(p.deposited);
                setDepositing(false);
              }}
            />
          ) : (
            <Button size="sm" variant="ghost" icon="package" onClick={() => setDepositing(true)}>
              {ledger.parties.length === 1 ? `${p.deposit}: ${ledger.parties[0].name}` : p.depositTitle}
            </Button>
          )}
        </div>
      )}
      <DetailDrawer open={item !== null} title={item ? labels.text(item.name) : ''} onClose={close} closeLabel={dictionary.ui.close}>
        {item && <RulesText text={labels.text(item.description)} />}
      </DetailDrawer>
      {care && (
        <RepairDrawer
          line={repairing}
          care={care}
          onClose={closeRepair}
          labels={labels}
          dictionary={dictionary}
          stageLabel={(id) => conditionName(id) ?? id}
          costLabel={(copper) => formatPurse(copperToCoins(copper, book), book, dictionary.currencies, lang)}
        />
      )}
    </section>
  );
}
