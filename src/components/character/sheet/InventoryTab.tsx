/**
 * "Inventory" tab: equipment with quantities, the armor and shield that
 * count toward Armor Class marked as equipped, and coins. Item texts open
 * in the detail drawer. In a campaign, gold and items DM roles gave or took
 * (inventory ledger, phase P2c) are added to the starting equipment.
 */
import { useCallback, useState } from 'react';
import DetailDrawer from '../../base/DetailDrawer';
import Icon from '../../base/Icon';
import RulesText from '../../base/RulesText';
import type { TranslationDictionary } from '../../../i18n/en';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { CharacterSheet } from '../../../lib/rules/srd521/types';
import { formatMessage } from '../../../lib/ui/format';
import { applyInventoryChanges } from '../../../lib/campaign/inventory';
import { defaultCurrencyBook } from '../../../lib/campaign/currency';
import CoinPurse from '../../campaign/currency/CoinPurse';
import TransferForm from '../../campaign/distribution/TransferForm';
import Button from '../../base/Button';
import { showToast } from '../../../lib/ui/toast';
import type { InventoryLedgerView } from '../useInventoryLedger';
import type { RulesLabels } from '../labels';
import SearchAlias from './SearchAlias';
import { searchId, useSearchFilter } from './searchContext';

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
  const equipped = new Set([sheet.armorClass.armor, sheet.armorClass.shield].filter((ref): ref is string => ref !== null));
  const book = ledger?.book ?? defaultCurrencyBook();
  const { items, coins } = applyInventoryChanges(sheet.equipment, ledger?.changes ?? [], book);
  const hasCoins = Object.keys(coins).length > 0;
  // Search ids belong to the lines of the starting equipment; lines from the ledger have none
  const baseIndex = new Map(sheet.equipment.items.map((entry, index) => [entry.item, index]));
  const visible = useSearchFilter();
  const [depositing, setDepositing] = useState(false);
  const p = dictionary.partyStorage;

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
            return (
              <li key={`ref:${entry.ref}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="flex items-center gap-2 min-w-0">
                  {entry.quantity > 1 && <span className="font-mono text-fg-muted">{entry.quantity}</span>}
                  <span className="text-fg">
                    {labels.entry('item', entry.ref)}
                    {index !== undefined && <SearchAlias id={searchId.item(index)} />}
                  </span>
                  {equipped.has(entry.ref) && (
                    <span className="flex items-center gap-1 text-2xs text-accent">
                      <Icon name="shield-check" />
                      {t.equipped}
                    </span>
                  )}
                </span>
                {description && (
                  <button type="button" className="realm-details-link" aria-haspopup="dialog" onClick={() => setDetailRef(entry.ref)}>
                    <Icon name="info" />
                    {dictionary.ui.details}
                  </button>
                )}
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
      {ledger && ledger.parties.length > 0 && (items.length > 0 || hasCoins) && (
        <div className="mt-3 space-y-2">
          {depositing ? (
            <TransferForm
              title={p.depositTitle}
              source={{ items, coins }}
              book={book}
              labelOf={(entry) => ('ref' in entry ? labels.entry('item', entry.ref) : entry.name)}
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
    </section>
  );
}
