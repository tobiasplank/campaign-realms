/**
 * Asking to take coins or items out of the party chest (phase P2c, redesign
 * step 19): a row with a count for everything it holds, for whom and why.
 * A DM role or the leader decides.
 */
import { useState } from 'react';
import Alert from '../../base/Alert';
import Button from '../../base/Button';
import NumberStepper from '../../base/NumberStepper';
import PictureRow from '../../base/PictureRow';
import SelectField from '../../base/SelectField';
import TextField from '../../base/TextField';
import type { TranslationDictionary } from '../../../i18n/en';
import '../../../i18n/parts/items';
import '../../../i18n/parts/players';
import '../../../i18n/parts/trades';
import type { CurrencyBook, Purse } from '../../../lib/campaign/currency';
import { INVENTORY_LIMITS, itemKey, piecesOf, type Holdings, type ItemChange } from '../../../lib/campaign/inventory';
import { isTooLarge } from '../../../lib/campaign/inventoryStore';
import { formatMessage } from '../../../lib/ui/format';
import CoinMark from '../currency/CoinMark';
import { coinMetal, purseLines } from '../currency/labels';
import ItemPicture from './ItemPicture';
import type { ItemTexts } from './itemTexts';

interface TransferFormProps {
  /** What the chest holds */
  source: Holdings;
  book: CurrencyBook;
  texts: ItemTexts;
  /** The caller's characters in the party; no choice with one */
  targets: { id: string; name: string }[];
  onSubmit: (target: string, coins: Purse, items: ItemChange[], reason: string) => Promise<void>;
  onCancel: () => void;
  dictionary: TranslationDictionary;
  lang: string;
}

export default function TransferForm({ source, book, texts, targets, onSubmit, onCancel, dictionary, lang }: TransferFormProps) {
  const t = dictionary.partyStorage;
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const coins = purseLines(source.coins, book).map(({ key, count, currency, coin }) => ({ key, max: count, name: currency && coin ? coinMetal(currency, coin, dictionary.currencies) : dictionary.currencies.unknownCoin, picture: <CoinMark coin={coin} /> }));
  const items = source.items.map((item) => ({ key: itemKey(item), item, max: Math.min(item.quantity, INVENTORY_LIMITS.quantity), name: texts.labelOf(item), picture: <ItemPicture itemRef={'ref' in item ? item.ref : null} content={texts.content} /> }));
  // The chest may change while the form is open
  const chosen = ({ key, max }: { key: string; max: number }) => Math.min(counts[key] ?? 0, max);

  const submit = async () => {
    const purse: Purse = Object.fromEntries(coins.flatMap((line) => (chosen(line) > 0 ? [[line.key, chosen(line)]] : [])));
    const pieces = items.flatMap((line) => (chosen(line) > 0 ? [piecesOf(line.item, chosen(line))] : []));
    if (Object.keys(purse).length === 0 && pieces.length === 0) return setError(t.nothingChosen);
    setError(null);
    setBusy(true);
    try {
      await onSubmit(target, purse, pieces, reason.trim());
    } catch (err) {
      console.error('[party storage] Request failed:', err);
      setError(isTooLarge(err) ? dictionary.trades.tooLarge : t.actionFailed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <h3 className="font-serif text-xl font-semibold text-heading">{t.withdraw}</h3>
      <ul className="realm-surface realm-list-rule realm-picture-rows">
        {[...coins, ...items].map((line) => (
          <PictureRow
            key={line.key}
            picture={line.picture}
            name={line.name}
            detail={formatMessage(t.inStorage, { count: line.max.toLocaleString(lang) })}
            end={
              <NumberStepper
                label={formatMessage(t.countOf, { item: line.name })}
                decreaseLabel={t.lessOf}
                increaseLabel={t.moreOf}
                value={chosen(line)}
                min={0}
                max={line.max}
                typeable={line.max > 20}
                onChange={(value) => setCounts((current) => ({ ...current, [line.key]: value }))}
              />
            }
          />
        ))}
      </ul>
      {targets.length > 1 && <SelectField label={t.character} value={target} onChange={setTarget} options={targets.map((entry) => ({ value: entry.id, label: entry.name }))} />}
      <TextField label={t.reason} value={reason} onChange={setReason} maxLength={INVENTORY_LIMITS.reason} />
      <p className="text-xs text-fg-secondary">{t.withdrawHint}</p>
      {error && <Alert tone="warning">{error}</Alert>}
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          {t.back}
        </Button>
        <Button variant="primary" className="min-w-60" busy={busy} disabled={busy || !target} onClick={() => void submit()}>
          {t.submitWithdraw}
        </Button>
      </div>
    </div>
  );
}
