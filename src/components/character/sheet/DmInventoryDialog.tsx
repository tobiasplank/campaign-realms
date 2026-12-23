/**
 * DM roles change a character's inventory right on the sheet (without the
 * distribution wizard): coins set to the amount the character should hold,
 * items added from the campaign's item list, an optional reason. Everything
 * is one DM entry in the inventory ledger, which counts at once. Taking
 * items away stays on the item cards (count control).
 */
import { useMemo, useState } from 'react';
import Button from '../../base/Button';
import Dialog from '../../base/Dialog';
import NumberStepper from '../../base/NumberStepper';
import SearchField from '../../base/SearchField';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/base';
import '../../../i18n/parts/characters';
import '../../../i18n/parts/items';
import type { RulesContent } from '../../../lib/rules/srd521/content';
import type { RulesLabels } from '../labels';
import { coinKey, purseDelta, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { INVENTORY_LIMITS, type ItemChange } from '../../../lib/campaign/inventory';
import { coinName, currencyName } from '../../campaign/currency/labels';
import { formatMessage } from '../../../lib/ui/format';
import { showToast } from '../../../lib/ui/toast';
import '../../../styles/campaign.css';

const MATCHES_SHOWN = 8;

interface DmInventoryDialogProps {
  open: boolean;
  onClose: () => void;
  /** Coins the character holds now */
  coins: Purse;
  book: CurrencyBook;
  content: RulesContent;
  labels: RulesLabels;
  dictionary: TranslationDictionary;
  lang: string;
  /** Condition stage new items get (item conditions on); null without */
  defaultCondition: string | null;
  onSave: (coins: Purse, items: ItemChange[], reason: string) => Promise<void>;
}

export default function DmInventoryDialog({ open, onClose, coins, book, content, labels, dictionary, lang, defaultCondition, onSave }: DmInventoryDialogProps) {
  const t = dictionary.characters.equipment.dmEdit;
  const [target, setTarget] = useState<Purse>({});
  const [added, setAdded] = useState<{ ref: string; quantity: number }[]>([]);
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);

  const options = useMemo(
    () =>
      content
        .list('item')
        .map((entry) => ({ ref: entry.ref, label: labels.entry('item', entry.ref) }))
        .sort((a, b) => a.label.localeCompare(b.label, lang)),
    [content, labels, lang],
  );
  const matches = useMemo(() => {
    const query = search.trim().toLocaleLowerCase(lang);
    if (!query) return [];
    return options.filter((option) => option.label.toLocaleLowerCase(lang).includes(query)).slice(0, MATCHES_SHOWN);
  }, [options, search, lang]);

  const reset = () => {
    setTarget({});
    setAdded([]);
    setSearch('');
    setReason('');
  };
  const close = () => {
    reset();
    onClose();
  };

  const delta = purseDelta(coins, target);
  const changed = Object.keys(delta).length > 0 || added.length > 0;
  const add = (ref: string) => {
    setSearch('');
    if (added.some((entry) => entry.ref === ref) || added.length >= INVENTORY_LIMITS.items) return;
    setAdded([...added, { ref, quantity: 1 }]);
  };

  const save = async () => {
    setSaving(true);
    try {
      const items: ItemChange[] = added.map(({ ref, quantity }) => ({ ref, quantity, ...(defaultCondition ? { condition: defaultCondition } : {}) }));
      await onSave(delta, items, reason.trim());
      showToast(t.saved);
      close();
    } catch (err) {
      console.error('[inventory] Saving the DM change failed:', err);
      showToast(t.failed, 'danger');
    } finally {
      setSaving(false);
    }
  };

  const currencies = book.currencies.filter((currency) => currency.coins.some((coin) => !coin.archived));

  return (
    <Dialog
      open={open}
      title={t.title}
      description={t.text}
      onClose={close}
      closeLabel={dictionary.ui.close}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t.cancel}
          </Button>
          <Button variant="primary" icon="check" busy={saving} disabled={!changed || saving} onClick={() => void save()}>
            {t.save}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fg">{t.coinsTitle}</h3>
          {currencies.map((currency) => (
            <div key={currency.id} className="space-y-2">
              {currencies.length > 1 && <p className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">{currencyName(currency, dictionary.currencies)}</p>}
              <div className="grid gap-2 sm:grid-cols-2">
                {currency.coins
                  .filter((coin) => !coin.archived)
                  .map((coin) => {
                    const key = coinKey(currency.id, coin.id);
                    const name = coinName(currency, coin, dictionary.currencies);
                    const value = target[key] ?? coins[key] ?? 0;
                    return (
                      <div key={key} className="flex items-center justify-between gap-3 rounded-lg border border-line-subtle px-3 py-2">
                        <span className="text-sm text-fg">{name}</span>
                        <NumberStepper
                          label={name}
                          decreaseLabel={formatMessage(t.less, { coin: name })}
                          increaseLabel={formatMessage(t.more, { coin: name })}
                          value={value}
                          min={0}
                          max={INVENTORY_LIMITS.quantity * 100}
                          onChange={(next) => setTarget({ ...target, [key]: next })}
                          typeable
                        />
                      </div>
                    );
                  })}
              </div>
            </div>
          ))}
        </section>

        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-fg">{t.itemsTitle}</h3>
          <SearchField label={t.itemSearch} value={search} onChange={setSearch} placeholder={t.itemSearchPlaceholder} clearLabel={t.itemSearchClear} />
          {search.trim() && (
            <ul className="divide-y divide-line-subtle rounded-lg border border-line-subtle bg-surface">
              {matches.length === 0 ? (
                <li className="px-3 py-2 text-xs text-fg-muted">{t.noMatch}</li>
              ) : (
                matches.map((option) => (
                  <li key={option.ref}>
                    <button type="button" className="realm-dashboard-row w-full px-3 py-2 text-left text-sm text-fg" onClick={() => add(option.ref)}>
                      {option.label}
                    </button>
                  </li>
                ))
              )}
            </ul>
          )}
          {added.length > 0 && (
            <ul className="space-y-2">
              {added.map((entry) => {
                const name = labels.entry('item', entry.ref);
                return (
                  <li key={entry.ref} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-subtle px-3 py-2">
                    <span className="text-sm text-fg">{name}</span>
                    <span className="flex items-center gap-2">
                      <NumberStepper
                        label={formatMessage(t.quantityOf, { item: name })}
                        decreaseLabel={formatMessage(t.less, { coin: name })}
                        increaseLabel={formatMessage(t.more, { coin: name })}
                        value={entry.quantity}
                        min={1}
                        max={INVENTORY_LIMITS.quantity}
                        onChange={(quantity) => setAdded(added.map((other) => (other.ref === entry.ref ? { ...other, quantity } : other)))}
                        typeable
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        icon="trash"
                        aria-label={formatMessage(t.remove, { item: name })}
                        onClick={() => setAdded(added.filter((other) => other.ref !== entry.ref))}
                      />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-2xs text-fg-muted">{t.takeHint}</p>
        </section>

        <TextField label={t.reason} value={reason} onChange={setReason} maxLength={INVENTORY_LIMITS.reason} placeholder={t.reasonPlaceholder} />
      </div>
    </Dialog>
  );
}
