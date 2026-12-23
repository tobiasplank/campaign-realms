/**
 * Reward input of the quest editor: experience, coins of every campaign
 * currency, items and whether the reward is per person or shared. Used for
 * the final reward, the advance and partial rewards of objectives (phase Q2).
 */
import Button from '../base/Button';
import NumberField from '../base/NumberField';
import SegmentedControl from '../base/SegmentedControl';
import ComboboxField from '../base/ComboboxField';
import SelectField from '../base/SelectField';
import CoinIcon from '../campaign/currency/CoinIcon';
import { coinName, currencyName } from '../campaign/currency/labels';
import type { TranslationDictionary } from '../../i18n/en';
import '../../i18n/parts/base';
import '../../i18n/parts/items';
import '../../i18n/parts/quests';
import { uuidV7 } from '../../lib/crypto/campaignContent';
import { activeCoins, coinKey, type CurrencyBook } from '../../lib/campaign/currency';
import { formatMessage } from '../../lib/ui/format';
import { QUEST_LIMITS, type QuestReward, type QuestRewardItem, type RewardShare } from '../../lib/quests/quest';

export interface RewardItemRow extends QuestRewardItem {
  key: string;
}

export interface RewardState {
  xp: number | null;
  /** By coin key `<currencyId>:<coinId>` */
  coins: Record<string, number | null>;
  items: RewardItemRow[];
  share: RewardShare;
}

export const rewardState = (reward: QuestReward | undefined): RewardState => ({
  xp: reward?.xp || null,
  coins: { ...(reward?.coins ?? {}) },
  items: (reward?.items ?? []).map((item) => ({ ...item, key: uuidV7() })),
  share: reward?.share ?? 'total',
});

/** The input as a reward (text from elsewhere) */
export function toReward(state: RewardState, text = ''): QuestReward {
  return {
    xp: state.xp ?? 0,
    coins: Object.fromEntries(Object.entries(state.coins).filter((entry): entry is [string, number] => typeof entry[1] === 'number' && entry[1] > 0)),
    items: state.items.filter((item) => item.ref && item.quantity > 0).map((item) => ({ ref: item.ref, quantity: item.quantity, ...(item.condition ? { condition: item.condition } : {}) })),
    text,
    ...(state.share === 'each' ? { share: 'each' as const } : {}),
  };
}

interface RewardFieldsProps {
  value: RewardState;
  onChange: (value: RewardState) => void;
  dictionary: TranslationDictionary;
  book: CurrencyBook;
  itemOptions: { value: string; label: string }[];
  stageOptions: { value: string; label: string }[] | null;
}

export default function RewardFields({ value, onChange, dictionary, book, itemOptions, stageOptions }: RewardFieldsProps) {
  const f = dictionary.quests.form;
  const setItem = (key: string, change: Partial<RewardItemRow>) => onChange({ ...value, items: value.items.map((entry) => (entry.key === key ? { ...entry, ...change } : entry)) });
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <SegmentedControl
          label={f.rewardShare}
          value={value.share}
          onChange={(share) => onChange({ ...value, share })}
          options={[
            { value: 'total', label: f.shareTotal },
            { value: 'each', label: f.shareEach },
          ]}
        />
        <p className="text-xs text-fg-muted">{value.share === 'each' ? f.shareEachHint : f.shareTotalHint}</p>
      </div>
      <NumberField label={f.xp} value={value.xp} onChange={(xp) => onChange({ ...value, xp })} min={0} max={QUEST_LIMITS.xp} optional />
      {book.currencies.map((currency) => {
        const coins = activeCoins(currency).sort((a, b) => b.value - a.value);
        if (coins.length === 0) return null;
        return (
          <fieldset key={currency.id} className="space-y-2">
            <legend className="text-xs font-medium text-fg-secondary">{formatMessage(f.coinsOf, { currency: currencyName(currency, dictionary.currencies) })}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {coins.map((coin) => {
                const key = coinKey(currency.id, coin.id);
                return (
                  <NumberField
                    key={key}
                    label={coinName(currency, coin, dictionary.currencies)}
                    labelIcon={<CoinIcon icon={coin.icon} />}
                    value={value.coins[key] ?? null}
                    onChange={(amount) => onChange({ ...value, coins: { ...value.coins, [key]: amount } })}
                    min={0}
                    max={QUEST_LIMITS.coins}
                    optional
                  />
                );
              })}
            </div>
          </fieldset>
        );
      })}
      {value.items.map((row) => (
        <div key={row.key} className="grid gap-2 rounded-md border border-line-subtle bg-surface-sunken p-3 sm:grid-cols-[minmax(0,1fr)_7rem_10rem_auto] sm:items-end">
          {/* About 500 items: a searchable pick instead of a select */}
          <ComboboxField single label={f.item} searchLabel={f.item} placeholder={f.pickItem} options={itemOptions} value={row.ref ? [row.ref] : []} onChange={(refs) => setItem(row.key, { ref: refs[0] ?? '' })} clearLabel={dictionary.ui.clearSearch} noMatches={dictionary.ui.noMatches} />
          <NumberField label={f.quantity} value={row.quantity} onChange={(quantity) => setItem(row.key, { quantity: quantity ?? 1 })} min={1} max={QUEST_LIMITS.quantity} />
          {stageOptions ? <SelectField label={f.condition} value={row.condition ?? ''} onChange={(condition) => setItem(row.key, { condition: condition || undefined })} options={stageOptions} /> : <span />}
          <Button type="button" variant="ghost" icon="trash" aria-label={f.remove} onClick={() => onChange({ ...value, items: value.items.filter((entry) => entry.key !== row.key) })} />
        </div>
      ))}
      {value.items.length < QUEST_LIMITS.rewardItems && (
        <Button type="button" variant="secondary" size="sm" icon="plus" onClick={() => onChange({ ...value, items: [...value.items, { key: uuidV7(), ref: '', quantity: 1 }] })}>
          {f.addItem}
        </Button>
      )}
    </div>
  );
}
