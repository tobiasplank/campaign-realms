/**
 * Choice of coins and items from a holding (phase P2c): a member puts
 * things from their character into a party storage, asks to take things
 * out of it, or offers them to another character (phase P2d), optionally
 * asking for coins in return. Counts never exceed what the source holds.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import NumberField from '../../base/NumberField';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import CoinIcon from '../currency/CoinIcon';
import { purseLines, coinAbbr } from '../currency/labels';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import { activeCoins, CURRENCY_LIMITS, type CurrencyBook, type Purse } from '../../../lib/campaign/currency';
import { INVENTORY_LIMITS, itemKey, textDetails, type HeldItem, type Holdings, type ItemChange } from '../../../lib/campaign/inventory';
import { isTooLarge } from '../../../lib/campaign/inventoryStore';
import { formatMessage } from '../../../lib/ui/format';
import { clip } from '../../../lib/validate';

interface TransferFormProps {
  title: string;
  hint?: string;
  /** What the source holds */
  source: Holdings;
  book: CurrencyBook;
  labelOf: (item: HeldItem | ItemChange) => string;
  /** Targets to choose from (e.g. the character's parties); hidden with one */
  targets: { id: string; name: string }[];
  targetLabel: string;
  submitLabel: string;
  /** `asked`: coins wanted in return (only with `askLabel`) */
  onSubmit: (target: string, coins: Purse, items: ItemChange[], reason: string, asked: Purse) => Promise<void>;
  /** Shows coin fields for what the target gives in return */
  askLabel?: string;
  /** Shows the target choice even with one target */
  alwaysShowTarget?: boolean;
  onCancel: () => void;
  /** "{count} held" or "{count} in the storage" */
  heldLabel: string;
  dictionary: TranslationDictionary;
}

const positive = (counts: Record<string, number | null>): Purse =>
  Object.fromEntries(Object.entries(counts).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0));

export default function TransferForm({ title, hint, source, book, labelOf, targets, targetLabel, submitLabel, onSubmit, onCancel, heldLabel, dictionary, askLabel, alwaysShowTarget = false }: TransferFormProps) {
  const t = dictionary.partyStorage;
  const c = dictionary.currencies;
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  const [coins, setCoins] = useState<Record<string, number | null>>({});
  const [asked, setAsked] = useState<Record<string, number | null>>({});
  const [items, setItems] = useState<Record<string, number | null>>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lines = purseLines(source.coins, book);
  const submit = async () => {
    setError(null);
    const chosenCoins = positive(coins);
    const askedCoins = askLabel ? positive(asked) : {};
    const chosenItems: ItemChange[] = source.items.flatMap((item): ItemChange[] => {
      const count = items[itemKey(item)] ?? 0;
      if (!count || count <= 0) return [];
      return 'ref' in item ? [{ ref: item.ref, quantity: count }] : [{ name: item.name, quantity: count, ...textDetails(item) }];
    });
    if (Object.keys(chosenCoins).length === 0 && chosenItems.length === 0 && Object.keys(askedCoins).length === 0) return setError(t.nothingChosen);
    if (Object.entries(chosenCoins).some(([key, count]) => count > (source.coins[key] ?? 0))) return setError(t.tooMuch);
    if (chosenItems.some((item) => item.quantity > (source.items.find((held) => itemKey(held) === itemKey(item as HeldItem))?.quantity ?? 0))) return setError(t.tooMuch);
    setBusy(true);
    try {
      await onSubmit(target, chosenCoins, chosenItems, reason.trim(), askedCoins);
    } catch (err) {
      console.error('[party storage] Transfer failed:', err);
      setError(isTooLarge(err) ? dictionary.trades.tooLarge : t.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 rounded-lg border border-line-subtle bg-surface-sunken/40 p-3">
      <div className="space-y-1">
        <p className="text-sm font-semibold text-fg">{title}</p>
        {hint && <p className="text-2xs text-fg-muted">{hint}</p>}
      </div>
      {(targets.length > 1 || alwaysShowTarget) && <SelectField label={targetLabel} value={target} onChange={setTarget} options={targets.map((entry) => ({ value: entry.id, label: entry.name }))} className="w-72" />}
      {lines.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-fg-secondary">{t.coins}</legend>
          <div className="flex flex-wrap items-start gap-3">
            {lines.map((line) => (
              <div key={line.key} className="flex items-end gap-2">
                {line.coin && (
                  <span className="mb-3 text-xl">
                    <CoinIcon icon={line.coin.icon} />
                  </span>
                )}
                <NumberField
                  label={line.currency && line.coin ? coinAbbr(line.currency, line.coin, c) : c.unknownCoin}
                  value={coins[line.key] ?? null}
                  onChange={(value) => setCoins((current) => ({ ...current, [line.key]: value }))}
                  min={0}
                  max={line.count}
                  optional
                  hint={formatMessage(heldLabel, { count: line.count })}
                  className="w-28"
                />
              </div>
            ))}
          </div>
        </fieldset>
      )}
      {source.items.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-fg-secondary">{t.items}</legend>
          <div className="flex flex-wrap gap-3">
            {source.items.map((item) => (
              <NumberField
                key={itemKey(item)}
                label={labelOf(item)}
                value={items[itemKey(item)] ?? null}
                onChange={(value) => setItems((current) => ({ ...current, [itemKey(item)]: value }))}
                min={0}
                max={Math.min(item.quantity, INVENTORY_LIMITS.quantity)}
                optional
                hint={[formatMessage(heldLabel, { count: item.quantity }), 'name' in item && item.text ? clip(item.text, 60) : ''].filter(Boolean).join(' · ')}
                className="w-44"
              />
            ))}
          </div>
        </fieldset>
      )}
      {askLabel && (
        <fieldset className="space-y-2">
          <legend className="text-xs font-semibold text-fg-secondary">{askLabel}</legend>
          <div className="flex flex-wrap items-start gap-3">
            {book.currencies.flatMap((currency) =>
              activeCoins(currency).map((coin) => {
                const key = `${currency.id}:${coin.id}`;
                return (
                  <div key={key} className="flex items-end gap-2">
                    <span className="mb-3 text-xl">
                      <CoinIcon icon={coin.icon} />
                    </span>
                    <NumberField
                      label={coinAbbr(currency, coin, c)}
                      value={asked[key] ?? null}
                      onChange={(value) => setAsked((current) => ({ ...current, [key]: value }))}
                      min={0}
                      max={CURRENCY_LIMITS.count}
                      optional
                      className="w-28"
                    />
                  </div>
                );
              }),
            )}
          </div>
        </fieldset>
      )}
      <TextField label={t.reason} value={reason} onChange={setReason} maxLength={INVENTORY_LIMITS.reason} />
      {error && <Alert tone="warning">{error}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="sm" busy={busy} disabled={busy || !target} onClick={() => void submit()}>
          {submitLabel}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel} disabled={busy}>
          {t.cancel}
        </Button>
      </div>
    </div>
  );
}
